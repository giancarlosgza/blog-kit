import { isIP } from 'node:net'
import { SafeFetchError, safeHttpsGet } from '#admin/server/net/safeFetch'
import { OAuthError } from './errors'
import { isAcceptableRedirectUri } from './redirect'

export { isBlockedAddress } from '#admin/server/net/safeFetch'

/**
 * Client ID Metadata Documents: the client's `client_id` is an HTTPS URL that serves its own
 * registration (name, redirect URIs). There is nothing to register and nothing to store, but the
 * server fetches a URL chosen by the caller, so the fetch is locked down against SSRF.
 */
export interface IClientMetadata {
  clientId: string
  clientHost: string
  clientName?: string
  redirectUris: string[]
}

export interface IFetchedDocument {
  status: number
  body: string
  cacheControl?: string
}

export type DocumentFetcher = (url: URL) => Promise<IFetchedDocument>

const MAX_DOCUMENT_BYTES = 64 * 1024
const FETCH_TIMEOUT_MS = 5000
const MIN_CACHE_MS = 60 * 1000
const DEFAULT_CACHE_MS = 60 * 60 * 1000
const MAX_CACHE_MS = 24 * 60 * 60 * 1000
const MAX_CACHE_ENTRIES = 100
const MAX_REDIRECT_URIS = 20

/** `*` allows any host; otherwise the host must be listed exactly. */
export function isClientHostAllowed(host: string, allowedHosts: string[]): boolean {
  return allowedHosts.includes('*') || allowedHosts.includes(host.toLowerCase())
}

/**
 * The `client_id` must be an HTTPS URL with a path, no credentials, no fragment, no dot segments
 * and a DNS name (never an IP literal) on the allowlist.
 */
export function parseClientIdUrl(clientId: unknown, allowedHosts: string[]): URL {
  if (typeof clientId !== 'string' || clientId.length > 2048)
    throw new OAuthError('invalid_client', 'client_id must be an HTTPS URL of a client metadata document')

  let url: URL
  try {
    url = new URL(clientId)
  } catch {
    throw new OAuthError('invalid_client', 'client_id must be an HTTPS URL of a client metadata document')
  }

  const hasDotSegment = clientId.split(/[?#]/)[0]!.split('/').some(segment => segment === '.' || segment === '..')
  if (url.protocol !== 'https:' || url.pathname === '/' || url.hash || url.username || url.password || hasDotSegment || url.href !== clientId)
    throw new OAuthError('invalid_client', 'client_id must be an HTTPS URL with a path and no fragment or credentials')
  if (url.port && url.port !== '443')
    throw new OAuthError('invalid_client', 'client_id must use the default HTTPS port')
  if (isIP(url.hostname.replace(/^\[|\]$/g, '')))
    throw new OAuthError('invalid_client', 'client_id must use a host name, not an IP address')
  if (!isClientHostAllowed(url.hostname, allowedHosts))
    throw new OAuthError('invalid_client', `Client host ${url.hostname} is not allowed to connect. Add it to NUXT_MCP_ALLOWED_CLIENT_HOSTS to accept it`)
  return url
}

/** Validates the fetched JSON: `client_id` must be the URL it was served from. */
export function parseClientDocument(url: URL, body: string): IClientMetadata {
  let document: Record<string, unknown>
  try {
    document = JSON.parse(body)
  } catch {
    throw new OAuthError('invalid_client', 'The client metadata document is not valid JSON')
  }
  if (!document || typeof document !== 'object' || Array.isArray(document))
    throw new OAuthError('invalid_client', 'The client metadata document is not a JSON object')
  if (document.client_id !== url.href)
    throw new OAuthError('invalid_client', 'The client metadata document does not match its client_id URL')

  const redirectUris = document.redirect_uris
  if (!Array.isArray(redirectUris) || !redirectUris.length || redirectUris.length > MAX_REDIRECT_URIS || !redirectUris.every(uri => typeof uri === 'string' && isAcceptableRedirectUri(uri)))
    throw new OAuthError('invalid_client', 'The client metadata document has no valid redirect_uris')

  // This server only knows public clients: no secret, PKCE instead
  const authMethod = document.token_endpoint_auth_method
  if (authMethod !== undefined && authMethod !== 'none')
    throw new OAuthError('invalid_client', 'Only public clients (token_endpoint_auth_method "none") are supported')

  const name = typeof document.client_name === 'string' ? document.client_name.trim().slice(0, 100) : ''
  return { clientId: url.href, clientHost: url.hostname, redirectUris: redirectUris as string[], ...(name ? { clientName: name } : {}) }
}

/** Cache lifetime from `Cache-Control`, clamped to one minute..one day; `no-store` keeps the minimum. */
export function cacheLifetimeMs(cacheControl: string | undefined): number {
  if (!cacheControl)
    return DEFAULT_CACHE_MS
  if (/no-store|no-cache/i.test(cacheControl))
    return MIN_CACHE_MS
  const maxAge = cacheControl.match(/max-age=(\d+)/i)
  if (!maxAge)
    return DEFAULT_CACHE_MS
  return Math.min(Math.max(Number(maxAge[1]) * 1000, MIN_CACHE_MS), MAX_CACHE_MS)
}

/** The client's metadata document, fetched with the shared SSRF-hardened HTTPS GET. */
export const fetchClientDocument: DocumentFetcher = async (url) => {
  try {
    const response = await safeHttpsGet(url, {
      maxBytes: MAX_DOCUMENT_BYTES,
      timeoutMs: FETCH_TIMEOUT_MS,
      headers: { 'accept': 'application/json', 'user-agent': 'blog-kit-admin-oauth' }
    })
    return { status: response.status, body: response.body.toString('utf8'), cacheControl: response.headers['cache-control'] }
  } catch (error) {
    const reason = error instanceof SafeFetchError ? error.reason : 'network'
    if (reason === 'too_large')
      throw new OAuthError('invalid_client', 'The client metadata document is too large')
    if (reason === 'timeout')
      throw new OAuthError('invalid_client', 'The client metadata document took too long to load')
    if (reason === 'read')
      throw new OAuthError('invalid_client', 'Could not read the client metadata document')
    // The cause stays in the server log; the client only learns that the fetch failed
    console.log(`[oauth] client metadata fetch failed for ${url.host}: ${(error as Error)?.message ?? error}`)
    throw new OAuthError('invalid_client', 'Could not load the client metadata document')
  }
}

/** Resolver with a small in-memory cache; one per server process. */
export function createClientResolver(fetcher: DocumentFetcher = fetchClientDocument, now: () => number = Date.now) {
  const cache = new Map<string, { client: IClientMetadata, expiresAt: number }>()

  return async function resolveClient(clientId: unknown, allowedHosts: string[]): Promise<IClientMetadata> {
    const url = parseClientIdUrl(clientId, allowedHosts)
    const cached = cache.get(url.href)
    if (cached && cached.expiresAt > now())
      return cached.client

    const response = await fetcher(url)
    // 3xx is refused too: a redirect could point anywhere
    if (response.status !== 200)
      throw new OAuthError('invalid_client', `The client metadata document answered with HTTP ${response.status}`)

    const client = parseClientDocument(url, response.body)
    if (cache.size >= MAX_CACHE_ENTRIES)
      cache.delete(cache.keys().next().value!)
    cache.set(url.href, { client, expiresAt: now() + cacheLifetimeMs(response.cacheControl) })
    return client
  }
}

export type ClientResolver = ReturnType<typeof createClientResolver>
