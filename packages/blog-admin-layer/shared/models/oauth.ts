/**
 * Scopes an MCP client can be granted. `posts:write` never includes publishing. `media:write` is
 * offered only while the site enables uploads, and only when a client asks for it.
 */
export const OAUTH_SCOPES = ['posts:read', 'posts:write', 'media:write'] as const
export type OAuthScope = typeof OAUTH_SCOPES[number]

/** What a client gets when it asks for no scope it knows, and all that is offered while uploads are off. */
export const DEFAULT_OAUTH_SCOPES: readonly OAuthScope[] = ['posts:read', 'posts:write']

/** Listed in the authorization server metadata only, so Claude asks for a refresh token. */
export const OFFLINE_ACCESS_SCOPE = 'offline_access'

export const OAUTH_SCOPE_LABELS: Record<OAuthScope, string> = {
  'posts:read': 'Read posts, drafts, tags, series and widgets',
  'posts:write': 'Create and edit its own drafts and submit them for review',
  'media:write': 'Add images to its own drafts'
}

/**
 * `oauthGrants/{id}`: one approved connection (a user who let a client in). Revoking the grant
 * ends every token issued under it. Dates are Unix ms here and Firestore Timestamps in the store.
 */
export interface IOAuthGrant {
  id: string
  uid: string
  clientId: string
  /** Host of the client metadata document URL; what the consent screen and the lists show. */
  clientHost: string
  clientName?: string
  scopes: OAuthScope[]
  resource: string
  createdAt: number
  lastUsedAt?: number
  revokedAt?: number
  /** Slides forward on every refresh; the TTL policy deletes the doc after it. */
  expiresAt: number
}

/** `oauthCodes/{sha256}`: single-use authorization code, bound to the PKCE challenge. */
export interface IOAuthCode {
  hash: string
  clientId: string
  clientHost: string
  clientName?: string
  redirectUri: string
  codeChallenge: string
  resource: string
  uid: string
  scopes: OAuthScope[]
  expiresAt: number
  usedAt?: number
  /** Set when the code is redeemed, so a replay can revoke what it issued. */
  grantId?: string
}

/** `oauthTokens/{sha256}`: access or refresh token; only the hash is stored. */
export interface IOAuthToken {
  hash: string
  type: 'access' | 'refresh'
  grantId: string
  uid: string
  clientId: string
  scopes: OAuthScope[]
  resource: string
  expiresAt: number
  /** Refresh tokens only: when it was exchanged for a new pair. */
  rotatedAt?: number
}

/** Grant as the admin lists show it (no token material). */
export interface IOAuthGrantSummary {
  id: string
  uid: string
  userName?: string
  clientHost: string
  clientName?: string
  scopes: OAuthScope[]
  createdAt: number
  lastUsedAt: number | null
}

/** What the consent screen needs to describe an authorization request. */
export interface IOAuthRequestInfo {
  clientHost: string
  clientName?: string
  redirectHost: string
  isLoopbackRedirect: boolean
  scopes: OAuthScope[]
}

/** `GET /api/oauth/grants`: the connected apps and the URL to add in Claude. */
export interface IOAuthGrantsResponse {
  /** The MCP endpoint, to paste into Claude as a custom connector. */
  connectorUrl: string
  grants: IOAuthGrantSummary[]
}
