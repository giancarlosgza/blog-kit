const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]']

function parse(value: string): URL | null {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

export function isLoopbackRedirect(uri: string): boolean {
  const url = parse(uri)
  return !!url && url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname)
}

/** Redirect targets must be HTTPS or plain-HTTP loopback, with no fragment and no credentials. */
export function isAcceptableRedirectUri(uri: string): boolean {
  const url = parse(uri)
  if (!url || url.hash || url.username || url.password)
    return false
  return url.protocol === 'https:' || isLoopbackRedirect(uri)
}

/**
 * Exact string match against the client's registered URIs. The one exception is RFC 8252
 * loopback: native clients (Claude Code) listen on a random port, so for `http://localhost`,
 * `127.0.0.1` and `[::1]` everything but the port must match.
 */
export function isRedirectUriAllowed(requested: string, registered: string[]): boolean {
  if (!isAcceptableRedirectUri(requested))
    return false
  if (registered.includes(requested))
    return true
  if (!isLoopbackRedirect(requested))
    return false

  const url = parse(requested)!
  return registered.some((candidate) => {
    if (!isLoopbackRedirect(candidate))
      return false
    const other = parse(candidate)!
    return other.hostname === url.hostname && other.pathname === url.pathname && other.search === url.search
  })
}

/** Host shown on the consent screen (with the port for loopback, where it tells the apps apart). */
export function redirectHost(uri: string): string {
  return parse(uri)?.host ?? ''
}

/** Appends OAuth response parameters to the redirect URI, keeping any query it already has. */
export function buildRedirect(uri: string, params: Record<string, string | undefined>): string {
  const url = new URL(uri)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined)
      url.searchParams.set(key, value)
  }
  return url.toString()
}
