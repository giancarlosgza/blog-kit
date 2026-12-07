import type { IOAuthCode, IOAuthGrant, IOAuthRequestInfo, IOAuthToken, OAuthScope } from '#admin/shared/models/oauth'
import type { IClientMetadata } from './cimd'
import type { IOAuthStore } from './store'
import { DEFAULT_OAUTH_SCOPES, OAUTH_SCOPES } from '#admin/shared/models/oauth'
import { OAuthError } from './errors'
import { isSameResource } from './metadata'
import { buildRedirect, isLoopbackRedirect, isRedirectUriAllowed, redirectHost } from './redirect'
import {
  ACCESS_TOKEN_TTL_MS,
  AUTH_CODE_TTL_MS,
  generateToken,
  hashToken,
  hasTokenPrefix,
  isValidCodeChallenge,
  REFRESH_REUSE_GRACE_MS,
  REFRESH_TOKEN_TTL_MS,
  verifyPkce
} from './tokens'

/** A grant's `lastUsedAt` is written at most this often per process. */
export const GRANT_TOUCH_INTERVAL_MS = 5 * 60 * 1000
const MAX_STATE_LENGTH = 2048

/** The authorize query, as it arrives (every value untrusted). */
export interface IAuthorizeParams {
  response_type?: unknown
  client_id?: unknown
  redirect_uri?: unknown
  code_challenge?: unknown
  code_challenge_method?: unknown
  scope?: unknown
  state?: unknown
  resource?: unknown
}

/** An authorize request that passed every check. */
export interface IAuthorizeRequest {
  client: IClientMetadata
  redirectUri: string
  codeChallenge: string
  scopes: OAuthScope[]
  resource: string
  state?: string
}

export interface ITokenResponse {
  access_token: string
  token_type: 'Bearer'
  expires_in: number
  refresh_token: string
  scope: string
}

/** Who a valid access token speaks for. */
export interface IAccessTokenInfo {
  uid: string
  grantId: string
  clientId: string
  scopes: OAuthScope[]
  expiresAt: number
}

/**
 * Keeps the requested scopes this server offers and drops the rest (`offline_access` included:
 * refresh tokens are always issued; `media:write` while uploads are off). No scope, or none
 * offered, means the default set, which never includes `media:write`: it is granted only on request.
 */
export function parseScopes(scope: unknown, offered: readonly OAuthScope[] = DEFAULT_OAUTH_SCOPES): OAuthScope[] {
  const requested = typeof scope === 'string' ? scope.split(/\s+/).filter(Boolean) : []
  const known = OAUTH_SCOPES.filter(candidate => offered.includes(candidate) && requested.includes(candidate))
  return known.length ? known : [...DEFAULT_OAUTH_SCOPES]
}

/**
 * Validates an authorize request against the client's own metadata document. Runs twice: when the
 * consent screen loads and again when the user approves, so nothing the browser sends is trusted.
 * `offered` is what this server grants now (`offeredScopes`).
 */
export function validateAuthorizeRequest(params: IAuthorizeParams, client: IClientMetadata, resource: string, offered: readonly OAuthScope[] = DEFAULT_OAUTH_SCOPES): IAuthorizeRequest {
  if (params.response_type !== 'code')
    throw new OAuthError('unsupported_response_type', 'response_type must be "code"')
  if (typeof params.redirect_uri !== 'string' || !isRedirectUriAllowed(params.redirect_uri, client.redirectUris))
    throw new OAuthError('invalid_request', 'redirect_uri is not registered for this client')
  if (params.code_challenge_method !== 'S256' || !isValidCodeChallenge(params.code_challenge))
    throw new OAuthError('invalid_request', 'PKCE with code_challenge_method S256 is required')
  if (params.resource !== undefined && (typeof params.resource !== 'string' || !isSameResource(params.resource, resource)))
    throw new OAuthError('invalid_target', 'resource does not match this MCP server')
  if (params.state !== undefined && (typeof params.state !== 'string' || params.state.length > MAX_STATE_LENGTH))
    throw new OAuthError('invalid_request', 'state is too long')

  return {
    client,
    redirectUri: params.redirect_uri,
    codeChallenge: params.code_challenge,
    scopes: parseScopes(params.scope, offered),
    resource,
    ...(typeof params.state === 'string' ? { state: params.state } : {})
  }
}

/** What the consent screen shows. */
export function describeAuthorizeRequest(request: IAuthorizeRequest): IOAuthRequestInfo {
  return {
    clientHost: request.client.clientHost,
    ...(request.client.clientName ? { clientName: request.client.clientName } : {}),
    redirectHost: redirectHost(request.redirectUri),
    isLoopbackRedirect: isLoopbackRedirect(request.redirectUri),
    scopes: request.scopes
  }
}

/** The user approved: mint a single-use code and build the redirect back to the client. */
export async function approveAuthorizeRequest(store: IOAuthStore, request: IAuthorizeRequest, uid: string, issuer: string, now: number): Promise<string> {
  const code = generateToken('code')
  await store.createCode({
    hash: hashToken(code),
    clientId: request.client.clientId,
    clientHost: request.client.clientHost,
    ...(request.client.clientName ? { clientName: request.client.clientName } : {}),
    redirectUri: request.redirectUri,
    codeChallenge: request.codeChallenge,
    resource: request.resource,
    uid,
    scopes: request.scopes,
    expiresAt: now + AUTH_CODE_TTL_MS
  })
  return buildRedirect(request.redirectUri, { code, state: request.state, iss: issuer })
}

/** The user declined: the client still gets an answer (RFC 6749 section 4.1.2.1). */
export function denyAuthorizeRequest(request: IAuthorizeRequest, issuer: string): string {
  return buildRedirect(request.redirectUri, { error: 'access_denied', error_description: 'The user denied the request', state: request.state, iss: issuer })
}

function issueTokens(grant: IOAuthGrant, now: number): { response: ITokenResponse, access: IOAuthToken, refresh: IOAuthToken } {
  const accessToken = generateToken('access')
  const refreshToken = generateToken('refresh')
  const shared = { grantId: grant.id, uid: grant.uid, clientId: grant.clientId, scopes: grant.scopes, resource: grant.resource }
  return {
    response: {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
      refresh_token: refreshToken,
      scope: grant.scopes.join(' ')
    },
    access: { ...shared, hash: hashToken(accessToken), type: 'access', expiresAt: now + ACCESS_TOKEN_TTL_MS },
    refresh: { ...shared, hash: hashToken(refreshToken), type: 'refresh', expiresAt: now + REFRESH_TOKEN_TTL_MS }
  }
}

/** `revokeGrantId`: the failure is a replay, so the grant behind it is revoked once the transaction ends. */
type FlowResult = { ok: true, response: ITokenResponse } | { ok: false, error: OAuthError, revokeGrantId?: string }

const invalidGrant = (description: string, revokeGrantId?: string): FlowResult => ({ ok: false, error: new OAuthError('invalid_grant', description), revokeGrantId })

async function settle(store: IOAuthStore, result: FlowResult, now: number): Promise<ITokenResponse> {
  if (result.ok)
    return result.response
  if (result.revokeGrantId)
    await store.revokeGrant(result.revokeGrantId, now)
  throw result.error
}

/**
 * `authorization_code` grant. The code is single use: redeeming it twice revokes the grant the
 * first redemption created (the code leaked).
 */
export async function exchangeAuthorizationCode(
  store: IOAuthStore,
  input: { code: unknown, clientId: unknown, redirectUri: unknown, codeVerifier: unknown, resource?: unknown },
  now: number
): Promise<ITokenResponse> {
  if (typeof input.code !== 'string' || !hasTokenPrefix(input.code, 'code'))
    throw new OAuthError('invalid_grant', 'The authorization code is invalid')
  const hash = hashToken(input.code)

  const result = await store.transaction<FlowResult>(async (tx) => {
    const code: IOAuthCode | null = await tx.getCode(hash)
    if (!code)
      return invalidGrant('The authorization code is invalid')
    if (code.usedAt)
      return invalidGrant('The authorization code was already used', code.grantId)
    if (code.expiresAt <= now)
      return invalidGrant('The authorization code has expired')
    if (input.clientId !== code.clientId || input.redirectUri !== code.redirectUri)
      return invalidGrant('client_id or redirect_uri does not match the authorization request')
    if (!verifyPkce(input.codeVerifier, code.codeChallenge))
      return invalidGrant('The PKCE code_verifier does not match')
    if (input.resource !== undefined && (typeof input.resource !== 'string' || !isSameResource(input.resource, code.resource)))
      return { ok: false, error: new OAuthError('invalid_target', 'resource does not match the authorization request') }

    const grant: IOAuthGrant = {
      id: store.newId(),
      uid: code.uid,
      clientId: code.clientId,
      clientHost: code.clientHost,
      ...(code.clientName ? { clientName: code.clientName } : {}),
      scopes: code.scopes,
      resource: code.resource,
      createdAt: now,
      expiresAt: now + REFRESH_TOKEN_TTL_MS
    }
    const tokens = issueTokens(grant, now)
    tx.putGrant(grant)
    tx.putToken(tokens.access)
    tx.putToken(tokens.refresh)
    tx.updateCode(hash, { usedAt: now, grantId: grant.id })
    return { ok: true, response: tokens.response }
  })

  return settle(store, result, now)
}

/**
 * `refresh_token` grant with rotation: every use returns a new refresh token and retires the old
 * one. A retired token replayed after the grace window means two parties hold the family, so the
 * whole grant is revoked.
 */
export async function refreshTokens(
  store: IOAuthStore,
  input: { refreshToken: unknown, clientId: unknown, scope?: unknown, resource?: unknown },
  now: number
): Promise<ITokenResponse> {
  if (typeof input.refreshToken !== 'string' || !hasTokenPrefix(input.refreshToken, 'refresh'))
    throw new OAuthError('invalid_grant', 'The refresh token is invalid')
  const hash = hashToken(input.refreshToken)

  const result = await store.transaction<FlowResult>(async (tx) => {
    const token = await tx.getToken(hash)
    if (!token || token.type !== 'refresh')
      return invalidGrant('The refresh token is invalid')
    const grant = await tx.getGrant(token.grantId)
    if (!grant || grant.revokedAt)
      return invalidGrant('The connection was revoked')
    if (input.clientId !== token.clientId)
      return invalidGrant('client_id does not match the refresh token')
    // Checked before expiry: a retired token keeps its record so a late replay is still caught
    if (token.rotatedAt && now - token.rotatedAt > REFRESH_REUSE_GRACE_MS)
      return invalidGrant('The refresh token was already used', grant.id)
    if (token.expiresAt <= now || grant.expiresAt <= now)
      return invalidGrant('The refresh token has expired')
    if (input.resource !== undefined && (typeof input.resource !== 'string' || !isSameResource(input.resource, token.resource)))
      return { ok: false, error: new OAuthError('invalid_target', 'resource does not match the refresh token') }

    // A refresh may narrow the scope for this token pair but never widen the grant, which bounds
    // it: any known scope may be named here
    let scopes = token.scopes
    if (typeof input.scope === 'string' && input.scope.trim()) {
      const requested = parseScopes(input.scope, OAUTH_SCOPES)
      if (!requested.every(scope => grant.scopes.includes(scope)))
        return { ok: false, error: new OAuthError('invalid_scope', 'The requested scope exceeds the granted scope') }
      scopes = requested
    }

    const tokens = issueTokens({ ...grant, scopes }, now)
    tx.putToken(tokens.access)
    tx.putToken(tokens.refresh)
    if (!token.rotatedAt)
      tx.updateToken(hash, { rotatedAt: now })
    tx.updateGrant(grant.id, { lastUsedAt: now, expiresAt: now + REFRESH_TOKEN_TTL_MS })
    return { ok: true, response: tokens.response }
  })

  return settle(store, result, now)
}

/**
 * Resolves a bearer token to its user. `null` for anything that is not a live access token issued
 * for this resource (RFC 8707): a token for another audience must never be accepted.
 */
export async function verifyAccessToken(store: IOAuthStore, bearer: unknown, resource: string, now: number): Promise<IAccessTokenInfo | null> {
  if (typeof bearer !== 'string' || !hasTokenPrefix(bearer, 'access'))
    return null
  const token = await store.getToken(hashToken(bearer))
  if (!token || token.type !== 'access' || token.expiresAt <= now || !isSameResource(token.resource, resource))
    return null
  return { uid: token.uid, grantId: token.grantId, clientId: token.clientId, scopes: token.scopes, expiresAt: token.expiresAt }
}

/** RFC 7009: revoking either token ends the whole connection. Unknown tokens are not an error. */
export async function revokeByToken(store: IOAuthStore, value: unknown, now: number): Promise<void> {
  if (typeof value !== 'string' || !(hasTokenPrefix(value, 'access') || hasTokenPrefix(value, 'refresh')))
    return
  const token = await store.getToken(hashToken(value))
  if (token)
    await store.revokeGrant(token.grantId, now)
}
