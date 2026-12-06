import type { LookupAddress } from 'node:dns'
import { Buffer } from 'node:buffer'
import { lookup as dnsLookup } from 'node:dns'
import { request } from 'node:https'
import { isIP } from 'node:net'
import { OAuthError } from './errors'
import { isAcceptableRedirectUri } from './redirect'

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

function ipv4ToInt(address: string): number {
  return address.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0
}

const BLOCKED_V4: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3]
]

/** Loopback, private, link-local, CGNAT, documentation, multicast and reserved ranges. */
export function isBlockedAddress(address: string): boolean {
  const version = isIP(address)
  if (version === 4) {
    const value = ipv4ToInt(address)
    return BLOCKED_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (0xFFFFFFFF << (32 - bits)) >>> 0
      return (value & mask) === (ipv4ToInt(base) & mask)
    })
  }
  if (version === 6) {
    const lower = address.toLowerCase()
    // IPv4-mapped (::ffff:a.b.c.d) and NAT64 (64:ff9b::a.b.c.d) carry an IPv4 address
    const mapped = lower.match(/^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/)
    if (mapped)
      return isBlockedAddress(mapped[1]!)
    if (lower === '::' || lower === '::1' || lower.startsWith('::ffff:') || lower.startsWith('64:ff9b:'))
      return true
    const first = Number.parseInt(lower.split(':')[0] || '0', 16)
    // fc00::/7 unique local, fe80::/10 link-local, ff00::/8 multicast, 2001:db8::/32 documentation
    return (first & 0xFE00) === 0xFC00 || (first & 0xFFC0) === 0xFE80 || (first & 0xFF00) === 0xFF00 || lower.startsWith('2001:db8:')
  }
  return true
}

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

/**
 * HTTPS GET that cannot be steered at an internal address: the DNS answer is checked inside the
 * socket's own lookup (so a second, different answer can't be used for the connection), redirects
 * are not followed, and the response is capped in time and size.
 */
export const fetchClientDocument: DocumentFetcher = url => new Promise((resolve, reject) => {
  const fail = (description: string) => reject(new OAuthError('invalid_client', description))

  const req = request(url, {
    method: 'GET',
    headers: { 'accept': 'application/json', 'user-agent': 'blog-kit-admin-oauth' },
    timeout: FETCH_TIMEOUT_MS,
    lookup: (hostname, options, callback) => {
      dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
        if (error)
          return callback(error, '', 4)
        if (!addresses.length || addresses.some(entry => isBlockedAddress(entry.address)))
          return callback(new Error('Client metadata host resolves to a blocked address'), '', 4)
        if (options.all)
          return (callback as unknown as (err: null, list: LookupAddress[]) => void)(null, addresses)
        callback(null, addresses[0]!.address, addresses[0]!.family)
      })
    }
  }, (res) => {
    const chunks: Buffer[] = []
    let size = 0
    res.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_DOCUMENT_BYTES) {
        req.destroy()
        return fail('The client metadata document is too large')
      }
      chunks.push(chunk)
    })
    res.on('end', () => resolve({
      status: res.statusCode ?? 0,
      body: Buffer.concat(chunks).toString('utf8'),
      cacheControl: res.headers['cache-control']
    }))
    res.on('error', () => fail('Could not read the client metadata document'))
  })

  req.setTimeout(FETCH_TIMEOUT_MS, () => {
    req.destroy()
    fail('The client metadata document took too long to load')
  })
  req.on('error', (error) => {
    // The cause stays in the server log; the client only learns that the fetch failed
    console.log(`[oauth] client metadata fetch failed for ${url.host}: ${error.message}`)
    fail('Could not load the client metadata document')
  })
  req.end()
})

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
