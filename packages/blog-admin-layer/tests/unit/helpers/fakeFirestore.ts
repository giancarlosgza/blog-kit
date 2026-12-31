import type { Firestore } from 'firebase-admin/firestore'
import { FieldValue } from 'firebase-admin/firestore'

type Doc = Record<string, any>

/** A tiny in-memory Firestore: just what the MCP tools and the submit workflow touch. */
export function createFakeFirestore(initial: Record<string, Doc> = {}) {
  const store = new Map<string, Doc>(Object.entries(initial))
  const root: { db?: Firestore } = {}
  let autoId = 0

  const merge = (current: Doc | undefined, changes: Doc) => {
    const next = { ...current }
    for (const [key, value] of Object.entries(changes)) {
      if (value instanceof FieldValue && value.isEqual(FieldValue.delete()))
        delete next[key]
      else
        next[key] = value
    }
    return next
  }

  const snapshot = (path: string) => ({
    id: path.split('/').pop()!,
    exists: store.has(path),
    data: () => store.get(path),
    get: (field: string) => store.get(path)?.[field]
  })

  const docRef = (path: string) => ({
    id: path.split('/').pop()!,
    path,
    get firestore() {
      return root.db
    },
    collection: (name: string) => collectionRef(`${path}/${name}`),
    get: async () => snapshot(path)
  })

  function collectionRef(path: string) {
    const depth = path.split('/').length + 1
    const query = {
      select: () => query,
      limit: () => query,
      get: async () => {
        const docs = [...store.keys()]
          .filter(key => key.startsWith(`${path}/`) && key.split('/').length === depth)
          .map(snapshot)
        return { docs, size: docs.length, empty: docs.length === 0 }
      }
    }
    return { ...query, doc: (id?: string) => docRef(`${path}/${id ?? `auto-${++autoId}`}`) }
  }

  const db = {
    collection: collectionRef,
    runTransaction: async <T>(run: (tx: any) => Promise<T>): Promise<T> => {
      // Writes apply only if the callback resolves, like a real transaction
      const writes: (() => void)[] = []
      const result = await run({
        get: async (ref: { path: string }) => snapshot(ref.path),
        create: (ref: { path: string }, data: Doc) => {
          if (store.has(ref.path))
            throw new Error(`ALREADY_EXISTS: ${ref.path}`)
          writes.push(() => store.set(ref.path, merge(undefined, data)))
        },
        update: (ref: { path: string }, data: Doc) => {
          if (!store.has(ref.path))
            throw new Error(`NOT_FOUND: ${ref.path}`)
          writes.push(() => store.set(ref.path, merge(store.get(ref.path), data)))
        },
        set: (ref: { path: string }, data: Doc, options?: { merge?: boolean }) => {
          writes.push(() => store.set(ref.path, merge(options?.merge ? store.get(ref.path) : undefined, data)))
        },
        delete: (ref: { path: string }) => {
          writes.push(() => store.delete(ref.path))
        }
      })
      writes.forEach(write => write())
      return result
    }
  }

  root.db = db as unknown as Firestore
  return { db: root.db, store }
}
