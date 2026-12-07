import type { LookupAddress } from 'node:dns'
import type { IncomingHttpHeaders } from 'node:http'
import { Buffer } from 'node:buffer'
import { lookup as dnsLookup } from 'node:dns'
import { request } from 'node:https'
import { isIP } from 'node:net'

/**
 * The one way the server fetches a URL someone else chose (an OAuth client's metadata document,
 * an image an agent imports): HTTPS GET that cannot be steered at an internal address.
 */

/** Why a fetch failed; callers turn it into their own message. */
export type SafeFetchFailure = 'blocked' | 'network' | 'timeout' | 'too_large' | 'read'

export class SafeFetchError extends Error {
  constructor(readonly reason: SafeFetchFailure, message: string) {
    super(message)
    this.name = 'SafeFetchError'
  }
}

export interface ISafeFetchOptions {
  /** Bytes of body read before giving up; the request is aborted past it. */
  maxBytes: number
  timeoutMs: number
  headers?: Record<string, string>
}

export interface ISafeFetchResponse {
  status: number
  headers: IncomingHttpHeaders
  body: Buffer
}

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

/**
 * HTTPS GET: the DNS answer is checked inside the socket's own lookup (so a second, different
 * answer can't be used for the connection), redirects are not followed (a 3xx comes back as is for
 * the caller to refuse), and the response is capped in time and size.
 */
export function safeHttpsGet(url: URL, options: ISafeFetchOptions): Promise<ISafeFetchResponse> {
  return new Promise((resolve, reject) => {
    const fail = (reason: SafeFetchFailure, message: string) => reject(new SafeFetchError(reason, message))
    if (url.protocol !== 'https:')
      return fail('blocked', 'Only HTTPS URLs can be fetched')
    // An IP literal never goes through the lookup below, so it is checked here
    const literal = url.hostname.replace(/^\[|\]$/g, '')
    if (isIP(literal) && isBlockedAddress(literal))
      return fail('blocked', `${literal} is a blocked address`)

    const req = request(url, {
      method: 'GET',
      headers: options.headers,
      timeout: options.timeoutMs,
      lookup: (hostname, lookupOptions, callback) => {
        dnsLookup(hostname, { ...lookupOptions, all: true }, (error, addresses) => {
          if (error)
            return callback(error, '', 4)
          if (!addresses.length || addresses.some(entry => isBlockedAddress(entry.address)))
            return callback(new SafeFetchError('blocked', `${hostname} resolves to a blocked address`), '', 4)
          if (lookupOptions.all)
            return (callback as unknown as (err: null, list: LookupAddress[]) => void)(null, addresses)
          callback(null, addresses[0]!.address, addresses[0]!.family)
        })
      }
    }, (res) => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > options.maxBytes) {
          req.destroy()
          return fail('too_large', `The response is larger than ${options.maxBytes} bytes`)
        }
        chunks.push(chunk)
      })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }))
      res.on('error', error => fail('read', error.message))
    })

    req.setTimeout(options.timeoutMs, () => {
      req.destroy()
      fail('timeout', 'The request took too long')
    })
    req.on('error', (error) => {
      if (error instanceof SafeFetchError)
        return reject(error)
      fail('network', error.message)
    })
    req.end()
  })
}
