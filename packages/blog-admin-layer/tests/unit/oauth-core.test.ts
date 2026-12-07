import type { DocumentFetcher } from '#admin/server/oauth/cimd'
import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { cacheLifetimeMs, createClientResolver, isBlockedAddress, parseClientDocument, parseClientIdUrl } from '#admin/server/oauth/cimd'
import { OAuthError } from '#admin/server/oauth/errors'
import { authorizationServerMetadata, bearerChallenge, isSameResource, offeredScopes, protectedResourceMetadata, resolveMcpUrls } from '#admin/server/oauth/metadata'
import { createRateLimiter } from '#admin/server/oauth/rateLimit'
import { buildRedirect, isAcceptableRedirectUri, isRedirectUriAllowed, redirectHost } from '#admin/server/oauth/redirect'
import { generateToken, hashToken, hasTokenPrefix, isValidCodeChallenge, verifyPkce } from '#admin/server/oauth/tokens'

const URLS = { issuer: 'https://admin.example.com', resource: 'https://admin.example.com/api/mcp' }
const CLIENT_ID = 'https://claude.ai/oauth/client-metadata'
const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback'

describe('resolveMcpUrls', () => {
  it('derives issuer and resource from the site URL', () => {
    expect(resolveMcpUrls('https://admin.example.com/')).toEqual(URLS)
    expect(resolveMcpUrls('https://admin.example.com/some/path')).toEqual(URLS)
  })

  it('refuses plain HTTP outside dev and anything that is not a URL', () => {
    expect(resolveMcpUrls('http://admin.example.com')).toBeNull()
    expect(resolveMcpUrls('http://localhost:3032', true)).toEqual({ issuer: 'http://localhost:3032', resource: 'http://localhost:3032/api/mcp' })
    expect(resolveMcpUrls('')).toBeNull()
    expect(resolveMcpUrls(undefined)).toBeNull()
    expect(resolveMcpUrls('ftp://admin.example.com', true)).toBeNull()
  })
})

describe('metadata documents', () => {
  it('protected resource metadata names the entered URL and this issuer first', () => {
    const doc = protectedResourceMetadata(URLS, 'Blog Admin')
    expect(doc.resource).toBe('https://admin.example.com/api/mcp')
    expect(doc.authorization_servers).toEqual(['https://admin.example.com'])
    expect(doc.scopes_supported).toEqual(['posts:read', 'posts:write'])
    // The spec keeps offline_access out of the resource metadata
    expect(doc.scopes_supported).not.toContain('offline_access')
  })

  it('authorization server metadata advertises CIMD, PKCE S256 and public clients', () => {
    const doc = authorizationServerMetadata(URLS)
    expect(doc.issuer).toBe(URLS.issuer)
    expect(doc.authorization_endpoint).toBe('https://admin.example.com/oauth/authorize')
    expect(doc.token_endpoint).toBe('https://admin.example.com/oauth/token')
    expect(doc.code_challenge_methods_supported).toEqual(['S256'])
    expect(doc.grant_types_supported).toEqual(['authorization_code', 'refresh_token'])
    expect(doc.response_types_supported).toEqual(['code'])
    expect(doc.token_endpoint_auth_methods_supported).toContain('none')
    expect(doc.client_id_metadata_document_supported).toBe(true)
    expect(doc.scopes_supported).toContain('offline_access')
    // CIMD only: no dynamic registration endpoint
    expect(doc).not.toHaveProperty('registration_endpoint')
  })

  it('lists media:write only when uploads are on', () => {
    const on = offeredScopes(true)
    const off = offeredScopes(false)
    expect(protectedResourceMetadata(URLS, 'Blog Admin', off).scopes_supported).toEqual(['posts:read', 'posts:write'])
    expect(protectedResourceMetadata(URLS, 'Blog Admin', on).scopes_supported).toEqual(['posts:read', 'posts:write', 'media:write'])
    expect(authorizationServerMetadata(URLS, off).scopes_supported).toEqual(['posts:read', 'posts:write', 'offline_access'])
    expect(authorizationServerMetadata(URLS, on).scopes_supported).toEqual(['posts:read', 'posts:write', 'media:write', 'offline_access'])
    expect(bearerChallenge(URLS)).not.toContain('media:write')
    expect(bearerChallenge(URLS, { scopes: off })).not.toContain('media:write')
    expect(bearerChallenge(URLS, { scopes: on })).toContain('scope="posts:read posts:write media:write"')
  })

  it('builds the WWW-Authenticate challenge', () => {
    expect(bearerChallenge(URLS)).toBe('Bearer resource_metadata="https://admin.example.com/.well-known/oauth-protected-resource/api/mcp", scope="posts:read posts:write"')
    expect(bearerChallenge(URLS, { error: 'insufficient_scope', scopes: ['posts:write'], description: 'needs "write"' }))
      .toBe('Bearer error="insufficient_scope", resource_metadata="https://admin.example.com/.well-known/oauth-protected-resource/api/mcp", scope="posts:write", error_description="needs write"')
  })

  it('compares resources ignoring a trailing slash and letter case of the host', () => {
    expect(isSameResource('https://admin.example.com/api/mcp', 'https://ADMIN.example.com/api/mcp/')).toBe(true)
    expect(isSameResource('https://admin.example.com/api/mcp', 'https://admin.example.com/api/other')).toBe(false)
    expect(isSameResource('https://admin.example.com/api/mcp', 'https://evil.example.com/api/mcp')).toBe(false)
    expect(isSameResource('not a url', 'not a url')).toBe(false)
  })
})

describe('tokens and PKCE', () => {
  it('generates prefixed, unique tokens and stable hashes', () => {
    const token = generateToken('access')
    expect(token).toMatch(/^bkat_[\w-]{43}$/)
    expect(generateToken('refresh')).toMatch(/^bkrt_/)
    expect(generateToken('code')).toMatch(/^bkac_/)
    expect(generateToken('access')).not.toBe(token)
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/)
    expect(hashToken(token)).toBe(hashToken(token))
    expect(hasTokenPrefix(token, 'access')).toBe(true)
    expect(hasTokenPrefix(token, 'refresh')).toBe(false)
    expect(hasTokenPrefix('bkat_short', 'access')).toBe(false)
  })

  it('verifies S256 and nothing else', () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    // RFC 7636 appendix B test vector
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
    expect(isValidCodeChallenge(challenge)).toBe(true)
    expect(verifyPkce(verifier, challenge)).toBe(true)
    expect(verifyPkce(`${verifier}x`, challenge)).toBe(false)
    // "plain" would make the verifier equal the challenge
    expect(verifyPkce(challenge, challenge)).toBe(false)
    expect(verifyPkce('short', challenge)).toBe(false)
    expect(verifyPkce(undefined, challenge)).toBe(false)
    expect(isValidCodeChallenge('too-short')).toBe(false)
    expect(isValidCodeChallenge(undefined)).toBe(false)
  })
})

describe('redirect URIs', () => {
  const registered = [CLAUDE_CALLBACK, 'http://localhost/callback', 'http://127.0.0.1/callback']

  it('matches registered URIs exactly', () => {
    expect(isRedirectUriAllowed(CLAUDE_CALLBACK, registered)).toBe(true)
    expect(isRedirectUriAllowed(`${CLAUDE_CALLBACK}/`, registered)).toBe(false)
    expect(isRedirectUriAllowed(`${CLAUDE_CALLBACK}?x=1`, registered)).toBe(false)
    expect(isRedirectUriAllowed('https://claude.ai.evil.dev/api/mcp/auth_callback', registered)).toBe(false)
    expect(isRedirectUriAllowed('https://evil.dev/api/mcp/auth_callback', registered)).toBe(false)
  })

  it('ignores only the port on loopback', () => {
    expect(isRedirectUriAllowed('http://localhost:3118/callback', registered)).toBe(true)
    expect(isRedirectUriAllowed('http://127.0.0.1:51234/callback', registered)).toBe(true)
    expect(isRedirectUriAllowed('http://localhost:3118/other', registered)).toBe(false)
    expect(isRedirectUriAllowed('http://localhost:3118/callback?next=x', registered)).toBe(false)
    // [::1] is its own host: allowed only when the client registered it
    expect(isRedirectUriAllowed('http://[::1]:3118/callback', registered)).toBe(false)
    expect(isRedirectUriAllowed('http://[::1]:3118/callback', ['http://[::1]/callback'])).toBe(true)
    // A loopback redirect is never accepted for a client that registered none
    expect(isRedirectUriAllowed('http://localhost:3118/callback', [CLAUDE_CALLBACK])).toBe(false)
  })

  it('rejects unsafe targets', () => {
    expect(isAcceptableRedirectUri('http://example.com/callback')).toBe(false)
    expect(isAcceptableRedirectUri('https://example.com/callback#frag')).toBe(false)
    expect(isAcceptableRedirectUri('https://user:pass@example.com/callback')).toBe(false)
    expect(isAcceptableRedirectUri('javascript:alert(1)')).toBe(false)
    expect(isAcceptableRedirectUri('myapp://callback')).toBe(false)
    expect(isAcceptableRedirectUri('not a url')).toBe(false)
    expect(isRedirectUriAllowed('http://example.com/callback', ['http://example.com/callback'])).toBe(false)
  })

  it('builds the redirect and names its host', () => {
    expect(buildRedirect(CLAUDE_CALLBACK, { code: 'abc', state: 's 1', iss: 'https://admin.example.com', skipped: undefined }))
      .toBe('https://claude.ai/api/mcp/auth_callback?code=abc&state=s+1&iss=https%3A%2F%2Fadmin.example.com')
    expect(redirectHost('http://localhost:3118/callback')).toBe('localhost:3118')
    expect(redirectHost(CLAUDE_CALLBACK)).toBe('claude.ai')
  })
})

describe('client metadata documents', () => {
  const document = (overrides: Record<string, unknown> = {}) => JSON.stringify({ client_id: CLIENT_ID, client_name: 'Claude', redirect_uris: [CLAUDE_CALLBACK], token_endpoint_auth_method: 'none', ...overrides })
  const expectInvalid = (run: () => unknown) => expect(run).toThrow(OAuthError)

  it('accepts only allowlisted HTTPS URLs with a path', () => {
    expect(parseClientIdUrl(CLIENT_ID, ['claude.ai']).href).toBe(CLIENT_ID)
    expect(parseClientIdUrl('https://tool.example.dev/client.json', ['*']).hostname).toBe('tool.example.dev')
    expectInvalid(() => parseClientIdUrl(CLIENT_ID, ['claude.com']))
    expectInvalid(() => parseClientIdUrl('http://claude.ai/oauth/client-metadata', ['*']))
    expectInvalid(() => parseClientIdUrl('https://claude.ai/', ['*']))
    expectInvalid(() => parseClientIdUrl('https://claude.ai', ['*']))
    expectInvalid(() => parseClientIdUrl('https://claude.ai/a#frag', ['*']))
    expectInvalid(() => parseClientIdUrl('https://user:pw@claude.ai/a', ['*']))
    expectInvalid(() => parseClientIdUrl('https://claude.ai/a/../b', ['*']))
    expectInvalid(() => parseClientIdUrl('https://claude.ai:8443/a', ['*']))
    expectInvalid(() => parseClientIdUrl('https://127.0.0.1/a', ['*']))
    expectInvalid(() => parseClientIdUrl('https://[::1]/a', ['*']))
    expectInvalid(() => parseClientIdUrl('some-client-id', ['*']))
    expectInvalid(() => parseClientIdUrl(undefined, ['*']))
    expectInvalid(() => parseClientIdUrl(['https://claude.ai/a'], ['*']))
  })

  it('blocks internal addresses', () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '64:ff9b::10.0.0.1', '2001:db8::1', 'not-an-ip'])
      expect(isBlockedAddress(address), address).toBe(true)
    for (const address of ['8.8.8.8', '160.79.104.10', '172.32.0.1', '172.15.0.1', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'])
      expect(isBlockedAddress(address), address).toBe(false)
  })

  it('requires the document to match its URL and list safe redirects', () => {
    const url = new URL(CLIENT_ID)
    expect(parseClientDocument(url, document())).toEqual({ clientId: CLIENT_ID, clientHost: 'claude.ai', clientName: 'Claude', redirectUris: [CLAUDE_CALLBACK] })
    expectInvalid(() => parseClientDocument(url, document({ client_id: 'https://claude.ai/other' })))
    expectInvalid(() => parseClientDocument(url, document({ redirect_uris: [] })))
    expectInvalid(() => parseClientDocument(url, document({ redirect_uris: ['http://evil.dev/cb'] })))
    expectInvalid(() => parseClientDocument(url, document({ redirect_uris: 'https://claude.ai/cb' })))
    expectInvalid(() => parseClientDocument(url, document({ token_endpoint_auth_method: 'client_secret_basic' })))
    expectInvalid(() => parseClientDocument(url, 'not json'))
    expectInvalid(() => parseClientDocument(url, '[]'))
  })

  it('reads the cache lifetime within bounds', () => {
    expect(cacheLifetimeMs(undefined)).toBe(60 * 60 * 1000)
    expect(cacheLifetimeMs('public, max-age=600')).toBe(600_000)
    expect(cacheLifetimeMs('max-age=1')).toBe(60_000)
    expect(cacheLifetimeMs('max-age=99999999')).toBe(24 * 60 * 60 * 1000)
    expect(cacheLifetimeMs('no-store')).toBe(60_000)
  })

  it('fetches once, caches, and refuses redirects and errors', async () => {
    let time = 1_000_000
    const fetcher = vi.fn<DocumentFetcher>(async () => ({ status: 200, body: document(), cacheControl: 'max-age=120' }))
    const resolve = createClientResolver(fetcher, () => time)

    expect((await resolve(CLIENT_ID, ['claude.ai'])).clientHost).toBe('claude.ai')
    await resolve(CLIENT_ID, ['claude.ai'])
    expect(fetcher).toHaveBeenCalledTimes(1)

    time += 121_000
    await resolve(CLIENT_ID, ['claude.ai'])
    expect(fetcher).toHaveBeenCalledTimes(2)

    // The allowlist is checked before the cache and before any fetch
    await expect(resolve(CLIENT_ID, ['other.example'])).rejects.toThrow(OAuthError)
    expect(fetcher).toHaveBeenCalledTimes(2)

    for (const status of [301, 302, 404, 500]) {
      const failing = createClientResolver(async () => ({ status, body: document() }))
      await expect(failing(CLIENT_ID, ['*'])).rejects.toThrow(/HTTP/)
    }
  })
})

describe('rate limiter', () => {
  it('allows the limit per window and per key, then resets', () => {
    let time = 0
    const allow = createRateLimiter(2, 1000, () => time)
    expect(allow('a')).toBe(true)
    expect(allow('a')).toBe(true)
    expect(allow('a')).toBe(false)
    expect(allow('b')).toBe(true)
    time = 1000
    expect(allow('a')).toBe(true)
  })
})
