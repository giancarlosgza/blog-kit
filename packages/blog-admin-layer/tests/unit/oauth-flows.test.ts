import type { IClientMetadata } from '#admin/server/oauth/cimd'
import type { IAuthorizeParams } from '#admin/server/oauth/flows'
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { OAuthError } from '#admin/server/oauth/errors'
import {
  approveAuthorizeRequest,
  denyAuthorizeRequest,
  describeAuthorizeRequest,
  exchangeAuthorizationCode,
  parseScopes,
  refreshTokens,
  revokeByToken,
  validateAuthorizeRequest,
  verifyAccessToken
} from '#admin/server/oauth/flows'
import { offeredScopes } from '#admin/server/oauth/metadata'
import { ACCESS_TOKEN_TTL_MS, AUTH_CODE_TTL_MS, hashToken, REFRESH_REUSE_GRACE_MS, REFRESH_TOKEN_TTL_MS } from '#admin/server/oauth/tokens'
import { createMemoryOAuthStore } from './helpers/memoryOAuthStore'

const ISSUER = 'https://admin.example.com'
const RESOURCE = 'https://admin.example.com/api/mcp'
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url')
const T0 = 1_800_000_000_000

const client: IClientMetadata = {
  clientId: 'https://claude.ai/oauth/client-metadata',
  clientHost: 'claude.ai',
  clientName: 'Claude',
  redirectUris: [CALLBACK, 'http://localhost/callback']
}

function params(overrides: IAuthorizeParams = {}): IAuthorizeParams {
  return {
    response_type: 'code',
    client_id: client.clientId,
    redirect_uri: CALLBACK,
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    scope: 'posts:read posts:write offline_access',
    state: 'xyz',
    resource: RESOURCE,
    ...overrides
  }
}

let memory: ReturnType<typeof createMemoryOAuthStore>

/** Runs consent and returns the code from the redirect. */
async function authorize(overrides: IAuthorizeParams = {}, uid = 'user-1', now = T0): Promise<string> {
  const request = validateAuthorizeRequest(params(overrides), client, RESOURCE)
  const redirect = new URL(await approveAuthorizeRequest(memory.store, request, uid, ISSUER, now))
  return redirect.searchParams.get('code')!
}

function exchange(code: string, now = T0 + 1000, overrides: Record<string, unknown> = {}) {
  return exchangeAuthorizationCode(memory.store, {
    code,
    clientId: client.clientId,
    redirectUri: CALLBACK,
    codeVerifier: VERIFIER,
    resource: RESOURCE,
    ...overrides
  }, now)
}

const refresh = (refreshToken: unknown, now: number, overrides: Record<string, unknown> = {}) => refreshTokens(memory.store, { refreshToken, clientId: client.clientId, ...overrides }, now)

async function expectOAuthError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(() => null, caught => caught)
  expect(error).toBeInstanceOf(OAuthError)
  expect((error as OAuthError).code).toBe(code)
}

beforeEach(() => {
  memory = createMemoryOAuthStore()
})

describe('parseScopes', () => {
  it('keeps known scopes and defaults to all', () => {
    expect(parseScopes('posts:read')).toEqual(['posts:read'])
    expect(parseScopes('posts:write posts:read offline_access admin')).toEqual(['posts:read', 'posts:write'])
    expect(parseScopes(undefined)).toEqual(['posts:read', 'posts:write'])
    expect(parseScopes('offline_access')).toEqual(['posts:read', 'posts:write'])
    expect(parseScopes(['posts:read'])).toEqual(['posts:read', 'posts:write'])
  })
})

describe('media:write scope', () => {
  const WITH_UPLOADS = offeredScopes(true)

  it('is offered only while uploads are on', () => {
    expect(offeredScopes(false)).toEqual(['posts:read', 'posts:write'])
    expect(WITH_UPLOADS).toEqual(['posts:read', 'posts:write', 'media:write'])
  })

  it('is never granted by default, even with uploads on', () => {
    expect(parseScopes(undefined, WITH_UPLOADS)).toEqual(['posts:read', 'posts:write'])
    expect(parseScopes('', WITH_UPLOADS)).toEqual(['posts:read', 'posts:write'])
    expect(parseScopes('offline_access admin', WITH_UPLOADS)).toEqual(['posts:read', 'posts:write'])
    expect(validateAuthorizeRequest(params({ scope: undefined }), client, RESOURCE, WITH_UPLOADS).scopes).toEqual(['posts:read', 'posts:write'])
  })

  it('is granted when asked for and offered', () => {
    expect(parseScopes('posts:read posts:write media:write', WITH_UPLOADS)).toEqual(['posts:read', 'posts:write', 'media:write'])
    const request = validateAuthorizeRequest(params({ scope: 'posts:read posts:write media:write offline_access' }), client, RESOURCE, WITH_UPLOADS)
    expect(describeAuthorizeRequest(request).scopes).toEqual(['posts:read', 'posts:write', 'media:write'])
  })

  it('is dropped silently like any unknown scope while uploads are off', () => {
    expect(parseScopes('posts:read media:write')).toEqual(['posts:read'])
    expect(parseScopes('posts:read media:write', offeredScopes(false))).toEqual(['posts:read'])
    expect(parseScopes('media:write')).toEqual(['posts:read', 'posts:write'])
    expect(validateAuthorizeRequest(params({ scope: 'posts:read posts:write media:write' }), client, RESOURCE).scopes).toEqual(['posts:read', 'posts:write'])
  })

  it('reaches the token only through consent, and a refresh cannot add it', async () => {
    const request = validateAuthorizeRequest(params({ scope: 'posts:read posts:write media:write' }), client, RESOURCE, WITH_UPLOADS)
    const code = new URL(await approveAuthorizeRequest(memory.store, request, 'user-1', ISSUER, T0)).searchParams.get('code')!
    const granted = await exchange(code)
    expect(granted.scope).toBe('posts:read posts:write media:write')
    expect((await verifyAccessToken(memory.store, granted.access_token, RESOURCE, T0 + 2000))?.scopes).toEqual(['posts:read', 'posts:write', 'media:write'])
    // It may be narrowed away on refresh
    const narrowed = await refresh(granted.refresh_token, T0 + 5000, { scope: 'posts:read posts:write' })
    expect(narrowed.scope).toBe('posts:read posts:write')

    // A connection approved without it cannot gain it by refreshing
    const plain = await exchange(await authorize({}, 'user-2'))
    expect(plain.scope).toBe('posts:read posts:write')
    await expectOAuthError(refresh(plain.refresh_token, T0 + 5000, { scope: 'posts:read posts:write media:write' }), 'invalid_scope')
  })
})

describe('validateAuthorizeRequest', () => {
  const expectError = (overrides: IAuthorizeParams, code: string) => {
    try {
      validateAuthorizeRequest(params(overrides), client, RESOURCE)
      throw new Error('expected a rejection')
    } catch (error) {
      expect(error).toBeInstanceOf(OAuthError)
      expect((error as OAuthError).code).toBe(code)
    }
  }

  it('accepts a complete request', () => {
    const request = validateAuthorizeRequest(params(), client, RESOURCE)
    expect(request).toMatchObject({ redirectUri: CALLBACK, codeChallenge: CHALLENGE, scopes: ['posts:read', 'posts:write'], resource: RESOURCE, state: 'xyz' })
    expect(describeAuthorizeRequest(request)).toEqual({ clientHost: 'claude.ai', clientName: 'Claude', redirectHost: 'claude.ai', isLoopbackRedirect: false, scopes: ['posts:read', 'posts:write'] })
  })

  it('accepts a loopback redirect on any port and flags it', () => {
    const request = validateAuthorizeRequest(params({ redirect_uri: 'http://localhost:3118/callback' }), client, RESOURCE)
    expect(describeAuthorizeRequest(request)).toMatchObject({ redirectHost: 'localhost:3118', isLoopbackRedirect: true })
  })

  it('defaults a missing resource to this server', () => {
    expect(validateAuthorizeRequest(params({ resource: undefined }), client, RESOURCE).resource).toBe(RESOURCE)
  })

  it('rejects everything else', () => {
    expectError({ response_type: 'token' }, 'unsupported_response_type')
    expectError({ redirect_uri: 'https://evil.dev/callback' }, 'invalid_request')
    expectError({ redirect_uri: undefined }, 'invalid_request')
    expectError({ redirect_uri: [CALLBACK, CALLBACK] }, 'invalid_request')
    expectError({ code_challenge: undefined }, 'invalid_request')
    expectError({ code_challenge_method: 'plain' }, 'invalid_request')
    expectError({ code_challenge_method: undefined }, 'invalid_request')
    expectError({ resource: 'https://other.example.com/api/mcp' }, 'invalid_target')
    expectError({ state: 'x'.repeat(3000) }, 'invalid_request')
  })
})

describe('consent', () => {
  it('approval redirects with a single-use code, the state and the issuer', async () => {
    const request = validateAuthorizeRequest(params(), client, RESOURCE)
    const redirect = new URL(await approveAuthorizeRequest(memory.store, request, 'user-1', ISSUER, T0))
    expect(`${redirect.origin}${redirect.pathname}`).toBe(CALLBACK)
    expect(redirect.searchParams.get('state')).toBe('xyz')
    expect(redirect.searchParams.get('iss')).toBe(ISSUER)

    const code = redirect.searchParams.get('code')!
    expect(code).toMatch(/^bkac_/)
    // Only the hash is stored
    expect([...memory.codes.keys()]).toEqual([hashToken(code)])
    expect(JSON.stringify([...memory.codes.values()])).not.toContain(code)
    expect(memory.codes.get(hashToken(code))).toMatchObject({ uid: 'user-1', expiresAt: T0 + AUTH_CODE_TTL_MS, codeChallenge: CHALLENGE })
  })

  it('denial redirects with access_denied and issues nothing', () => {
    const redirect = new URL(denyAuthorizeRequest(validateAuthorizeRequest(params(), client, RESOURCE), ISSUER))
    expect(redirect.searchParams.get('error')).toBe('access_denied')
    expect(redirect.searchParams.get('state')).toBe('xyz')
    expect(redirect.searchParams.has('code')).toBe(false)
    expect(memory.codes.size).toBe(0)
  })
})

describe('authorization_code grant', () => {
  it('issues an access and refresh token bound to the user, scopes and resource', async () => {
    const tokens = await exchange(await authorize({ scope: 'posts:read' }))
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'posts:read' })
    expect(tokens.access_token).toMatch(/^bkat_/)
    expect(tokens.refresh_token).toMatch(/^bkrt_/)

    expect(await verifyAccessToken(memory.store, tokens.access_token, RESOURCE, T0 + 2000)).toMatchObject({ uid: 'user-1', scopes: ['posts:read'], grantId: 'grant-1' })
    expect(memory.grants.get('grant-1')).toMatchObject({ uid: 'user-1', clientHost: 'claude.ai', resource: RESOURCE, createdAt: T0 + 1000 })
    // Plain tokens never reach the store
    expect(JSON.stringify([...memory.tokens.entries()])).not.toContain(tokens.access_token)
    expect(JSON.stringify([...memory.tokens.entries()])).not.toContain(tokens.refresh_token)
  })

  it('rejects a wrong verifier, client, redirect or resource without consuming the code', async () => {
    const code = await authorize()
    await expectOAuthError(exchange(code, T0 + 1000, { codeVerifier: `${VERIFIER}x` }), 'invalid_grant')
    await expectOAuthError(exchange(code, T0 + 1000, { codeVerifier: undefined }), 'invalid_grant')
    await expectOAuthError(exchange(code, T0 + 1000, { clientId: 'https://evil.dev/client' }), 'invalid_grant')
    await expectOAuthError(exchange(code, T0 + 1000, { redirectUri: 'http://localhost:1/callback' }), 'invalid_grant')
    await expectOAuthError(exchange(code, T0 + 1000, { resource: 'https://other.example.com/api/mcp' }), 'invalid_target')
    expect(memory.grants.size).toBe(0)
    expect((await exchange(code)).access_token).toBeTruthy()
  })

  it('rejects unknown, malformed and expired codes', async () => {
    await expectOAuthError(exchange('bkac_'.padEnd(48, 'x')), 'invalid_grant')
    await expectOAuthError(exchange('nonsense'), 'invalid_grant')
    await expectOAuthError(exchange(undefined as never), 'invalid_grant')
    const code = await authorize()
    await expectOAuthError(exchange(code, T0 + AUTH_CODE_TTL_MS), 'invalid_grant')
  })

  it('a replayed code fails and revokes what the first use issued', async () => {
    const code = await authorize()
    const tokens = await exchange(code)
    await expectOAuthError(exchange(code, T0 + 2000), 'invalid_grant')

    expect(memory.grants.get('grant-1')?.revokedAt).toBe(T0 + 2000)
    expect(await verifyAccessToken(memory.store, tokens.access_token, RESOURCE, T0 + 3000)).toBeNull()
    await expectOAuthError(refresh(tokens.refresh_token, T0 + 3000), 'invalid_grant')
  })
})

describe('refresh_token grant', () => {
  it('rotates: a new pair comes back and the old refresh token is retired', async () => {
    const first = await exchange(await authorize())
    const later = T0 + 10 * 60 * 1000
    const second = await refresh(first.refresh_token, later)

    expect(second.refresh_token).not.toBe(first.refresh_token)
    expect(second.access_token).not.toBe(first.access_token)
    expect(await verifyAccessToken(memory.store, second.access_token, RESOURCE, later + 1)).toMatchObject({ uid: 'user-1' })
    expect(memory.tokens.get(hashToken(first.refresh_token))).toMatchObject({ rotatedAt: later })
    // The grant's lifetime slides forward
    expect(memory.grants.get('grant-1')).toMatchObject({ lastUsedAt: later, expiresAt: later + REFRESH_TOKEN_TTL_MS })

    const third = await refresh(second.refresh_token, later + 1000)
    expect(third.refresh_token).not.toBe(second.refresh_token)
  })

  it('tolerates a retried refresh inside the grace window', async () => {
    const first = await exchange(await authorize())
    const later = T0 + 60_000
    await refresh(first.refresh_token, later)
    const retry = await refresh(first.refresh_token, later + REFRESH_REUSE_GRACE_MS)
    expect(retry.access_token).toMatch(/^bkat_/)
    expect(memory.grants.get('grant-1')?.revokedAt).toBeUndefined()
  })

  it('reuse after the grace window revokes the whole grant', async () => {
    const first = await exchange(await authorize())
    const later = T0 + 60_000
    const second = await refresh(first.refresh_token, later)
    // The retired token keeps its record, so a replay long after is still recognised
    const replayAt = later + REFRESH_REUSE_GRACE_MS + 1

    await expectOAuthError(refresh(first.refresh_token, replayAt), 'invalid_grant')
    expect(memory.grants.get('grant-1')?.revokedAt).toBe(replayAt)
    // The legitimate holder's newer tokens die with it
    await expectOAuthError(refresh(second.refresh_token, replayAt + 1), 'invalid_grant')
    expect(await verifyAccessToken(memory.store, second.access_token, RESOURCE, replayAt + 1)).toBeNull()
  })

  it('answers invalid_grant for unknown, expired, foreign and access tokens', async () => {
    const tokens = await exchange(await authorize())
    await expectOAuthError(refresh('bkrt_'.padEnd(48, 'x'), T0 + 5000), 'invalid_grant')
    await expectOAuthError(refresh(undefined, T0 + 5000), 'invalid_grant')
    await expectOAuthError(refresh(tokens.access_token, T0 + 5000), 'invalid_grant')
    await expectOAuthError(refresh(tokens.refresh_token, T0 + 5000, { clientId: 'https://evil.dev/client' }), 'invalid_grant')
    await expectOAuthError(refresh(tokens.refresh_token, T0 + 1000 + REFRESH_TOKEN_TTL_MS), 'invalid_grant')
  })

  it('can narrow the scope but never widen it', async () => {
    const tokens = await exchange(await authorize({ scope: 'posts:read' }))
    await expectOAuthError(refresh(tokens.refresh_token, T0 + 5000, { scope: 'posts:read posts:write' }), 'invalid_scope')

    const full = await exchange(await authorize({ scope: 'posts:read posts:write' }, 'user-2'))
    const narrowed = await refresh(full.refresh_token, T0 + 5000, { scope: 'posts:read' })
    expect(narrowed.scope).toBe('posts:read')
    expect((await verifyAccessToken(memory.store, narrowed.access_token, RESOURCE, T0 + 6000))?.scopes).toEqual(['posts:read'])
  })

  it('rejects a different resource', async () => {
    const tokens = await exchange(await authorize())
    await expectOAuthError(refresh(tokens.refresh_token, T0 + 5000, { resource: 'https://other.example.com/api/mcp' }), 'invalid_target')
  })
})

describe('verifyAccessToken', () => {
  it('rejects expired tokens, refresh tokens, other audiences and garbage', async () => {
    const tokens = await exchange(await authorize())
    expect(await verifyAccessToken(memory.store, tokens.access_token, RESOURCE, T0 + 1000 + ACCESS_TOKEN_TTL_MS)).toBeNull()
    expect(await verifyAccessToken(memory.store, tokens.refresh_token, RESOURCE, T0 + 2000)).toBeNull()
    expect(await verifyAccessToken(memory.store, tokens.access_token, 'https://other.example.com/api/mcp', T0 + 2000)).toBeNull()
    expect(await verifyAccessToken(memory.store, 'bkat_'.padEnd(48, 'x'), RESOURCE, T0 + 2000)).toBeNull()
    expect(await verifyAccessToken(memory.store, 'eyJhbGciOi.some.jwt', RESOURCE, T0 + 2000)).toBeNull()
    expect(await verifyAccessToken(memory.store, undefined, RESOURCE, T0 + 2000)).toBeNull()
  })
})

describe('revocation', () => {
  it('revoking either token ends the connection', async () => {
    const tokens = await exchange(await authorize())
    await revokeByToken(memory.store, tokens.refresh_token, T0 + 5000)
    expect(await verifyAccessToken(memory.store, tokens.access_token, RESOURCE, T0 + 6000)).toBeNull()
    await expectOAuthError(refresh(tokens.refresh_token, T0 + 6000), 'invalid_grant')
    expect(await memory.store.listGrants('user-1')).toEqual([])
  })

  it('ignores unknown tokens', async () => {
    await expect(revokeByToken(memory.store, 'bkat_'.padEnd(48, 'x'), T0)).resolves.toBeUndefined()
    await expect(revokeByToken(memory.store, 42, T0)).resolves.toBeUndefined()
  })

  it('lists active grants per user, newest first', async () => {
    await exchange(await authorize({}, 'user-1'), T0 + 1000)
    await exchange(await authorize({}, 'user-2'), T0 + 2000)
    await exchange(await authorize({}, 'user-1'), T0 + 3000)
    expect((await memory.store.listGrants('user-1')).map(grant => grant.id)).toEqual(['grant-3', 'grant-1'])
    expect(await memory.store.listGrants()).toHaveLength(3)
  })
})
