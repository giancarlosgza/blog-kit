import type { IOAuthCode, IOAuthGrant, IOAuthToken } from '#admin/shared/models/oauth'

/**
 * Reads and writes inside one atomic unit. Firestore transactions need every read before the
 * first write, so the flows read first and then write; the in-memory test store does not care.
 */
export interface IOAuthTransaction {
  getCode: (hash: string) => Promise<IOAuthCode | null>
  getToken: (hash: string) => Promise<IOAuthToken | null>
  getGrant: (id: string) => Promise<IOAuthGrant | null>
  putToken: (token: IOAuthToken) => void
  putGrant: (grant: IOAuthGrant) => void
  updateCode: (hash: string, patch: Partial<IOAuthCode>) => void
  updateToken: (hash: string, patch: Partial<IOAuthToken>) => void
  updateGrant: (id: string, patch: Partial<IOAuthGrant>) => void
}

/** Persistence the OAuth flows need; Firestore in production, a Map in the unit tests. */
export interface IOAuthStore {
  newId: () => string
  transaction: <T>(run: (tx: IOAuthTransaction) => Promise<T>) => Promise<T>
  createCode: (code: IOAuthCode) => Promise<void>
  getToken: (hash: string) => Promise<IOAuthToken | null>
  getGrant: (id: string) => Promise<IOAuthGrant | null>
  /** Marks the grant revoked and deletes its tokens, so access ends at once. */
  revokeGrant: (id: string, now: number) => Promise<void>
  touchGrant: (id: string, now: number) => Promise<void>
  /** Active grants, newest first; all of them when `uid` is omitted. */
  listGrants: (uid?: string) => Promise<IOAuthGrant[]>
}
