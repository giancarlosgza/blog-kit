import type { DocumentData, Firestore } from 'firebase-admin/firestore'
import type { IOAuthCode, IOAuthGrant, IOAuthToken } from '#admin/shared/models/oauth'
import type { IOAuthStore, IOAuthTransaction } from './store'
import { Timestamp } from 'firebase-admin/firestore'

/** Server-only collections: `firestore.rules` denies every client read and write on them. */
export const OAUTH_COLLECTIONS = { grants: 'oauthGrants', codes: 'oauthCodes', tokens: 'oauthTokens' } as const

// The Firestore TTL policy only acts on Timestamp fields, so dates are stored as Timestamps
const DATE_FIELDS = ['createdAt', 'expiresAt', 'lastUsedAt', 'revokedAt', 'usedAt', 'rotatedAt']
const GRANT_LIST_LIMIT = 200
const TOKEN_DELETE_BATCH = 400

function toDoc(data: object): DocumentData {
  const out: DocumentData = {}
  for (const [key, value] of Object.entries(data)) {
    // The doc ID already holds these
    if (value === undefined || key === 'hash' || key === 'id')
      continue
    out[key] = DATE_FIELDS.includes(key) && typeof value === 'number' ? Timestamp.fromMillis(value) : value
  }
  return out
}

function fromDoc<T>(idField: 'hash' | 'id', id: string, data: DocumentData | undefined): T | null {
  if (!data)
    return null
  const out: Record<string, unknown> = { [idField]: id }
  for (const [key, value] of Object.entries(data))
    out[key] = value instanceof Timestamp ? value.toMillis() : value
  return out as T
}

/** OAuth persistence on Firestore through the Admin SDK. */
export function createFirestoreOAuthStore(db: Firestore): IOAuthStore {
  const grants = db.collection(OAUTH_COLLECTIONS.grants)
  const codes = db.collection(OAUTH_COLLECTIONS.codes)
  const tokens = db.collection(OAUTH_COLLECTIONS.tokens)

  return {
    newId: () => grants.doc().id,

    transaction: run => db.runTransaction(async (tx) => {
      const scoped: IOAuthTransaction = {
        getCode: async hash => fromDoc<IOAuthCode>('hash', hash, (await tx.get(codes.doc(hash))).data()),
        getToken: async hash => fromDoc<IOAuthToken>('hash', hash, (await tx.get(tokens.doc(hash))).data()),
        getGrant: async id => fromDoc<IOAuthGrant>('id', id, (await tx.get(grants.doc(id))).data()),
        putToken: token => void tx.create(tokens.doc(token.hash), toDoc(token)),
        putGrant: grant => void tx.create(grants.doc(grant.id), toDoc(grant)),
        updateCode: (hash, patch) => void tx.update(codes.doc(hash), toDoc(patch)),
        updateToken: (hash, patch) => void tx.update(tokens.doc(hash), toDoc(patch)),
        updateGrant: (id, patch) => void tx.update(grants.doc(id), toDoc(patch))
      }
      return run(scoped)
    }),

    createCode: async (code) => {
      await codes.doc(code.hash).create(toDoc(code))
    },

    getToken: async hash => fromDoc<IOAuthToken>('hash', hash, (await tokens.doc(hash).get()).data()),
    getGrant: async id => fromDoc<IOAuthGrant>('id', id, (await grants.doc(id).get()).data()),

    revokeGrant: async (id, now) => {
      // Mark first: a refresh racing this call then fails on the grant even if its token still exists
      // `expiresAt: now` lets the TTL policy clear the revoked grant
      await grants.doc(id).update({ revokedAt: Timestamp.fromMillis(now), expiresAt: Timestamp.fromMillis(now) }).catch(() => {})
      for (;;) {
        const snap = await tokens.where('grantId', '==', id).limit(TOKEN_DELETE_BATCH).get()
        if (snap.empty)
          break
        const batch = db.batch()
        snap.docs.forEach(doc => batch.delete(doc.ref))
        await batch.commit()
        if (snap.size < TOKEN_DELETE_BATCH)
          break
      }
    },

    touchGrant: async (id, now) => {
      await grants.doc(id).update({ lastUsedAt: Timestamp.fromMillis(now) }).catch(() => {})
    },

    listGrants: async (uid) => {
      const query = uid ? grants.where('uid', '==', uid) : grants
      const snap = await query.limit(GRANT_LIST_LIMIT).get()
      const now = Date.now()
      return snap.docs
        .map(doc => fromDoc<IOAuthGrant>('id', doc.id, doc.data())!)
        .filter(grant => !grant.revokedAt && grant.expiresAt > now)
        .sort((a, b) => b.createdAt - a.createdAt)
    }
  }
}
