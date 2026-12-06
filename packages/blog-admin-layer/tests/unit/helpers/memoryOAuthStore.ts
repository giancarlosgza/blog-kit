import type { IOAuthStore, IOAuthTransaction } from '#admin/server/oauth/store'
import type { IOAuthCode, IOAuthGrant, IOAuthToken } from '#admin/shared/models/oauth'

/** In-memory `IOAuthStore` with the same semantics as the Firestore one. */
export function createMemoryOAuthStore() {
  const codes = new Map<string, IOAuthCode>()
  const tokens = new Map<string, IOAuthToken>()
  const grants = new Map<string, IOAuthGrant>()
  let nextId = 0

  const patch = <T>(map: Map<string, T>, key: string, changes: Partial<T>) => {
    const current = map.get(key)
    if (!current)
      throw new Error(`No document ${key}`)
    map.set(key, { ...current, ...changes })
  }

  const store: IOAuthStore = {
    newId: () => `grant-${++nextId}`,
    transaction: async (run) => {
      const tx: IOAuthTransaction = {
        getCode: async hash => codes.get(hash) ?? null,
        getToken: async hash => tokens.get(hash) ?? null,
        getGrant: async id => grants.get(id) ?? null,
        putToken: token => void tokens.set(token.hash, token),
        putGrant: grant => void grants.set(grant.id, grant),
        updateCode: (hash, changes) => patch(codes, hash, changes),
        updateToken: (hash, changes) => patch(tokens, hash, changes),
        updateGrant: (id, changes) => patch(grants, id, changes)
      }
      return run(tx)
    },
    createCode: async code => void codes.set(code.hash, code),
    getToken: async hash => tokens.get(hash) ?? null,
    getGrant: async id => grants.get(id) ?? null,
    revokeGrant: async (id, now) => {
      if (grants.has(id))
        patch(grants, id, { revokedAt: now, expiresAt: now })
      for (const [hash, token] of tokens) {
        if (token.grantId === id)
          tokens.delete(hash)
      }
    },
    touchGrant: async (id, now) => {
      if (grants.has(id))
        patch(grants, id, { lastUsedAt: now })
    },
    listGrants: async uid => [...grants.values()]
      .filter(grant => !grant.revokedAt && (!uid || grant.uid === uid))
      .sort((a, b) => b.createdAt - a.createdAt)
  }

  return { store, codes, tokens, grants }
}
