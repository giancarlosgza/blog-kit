import type { OAuthScope } from '#admin/shared/models/oauth'
import { DEFAULT_OAUTH_SCOPES, OAUTH_SCOPES, OFFLINE_ACCESS_SCOPE } from '#admin/shared/models/oauth'

export const MCP_PATH = '/api/mcp'
export const AUTHORIZE_PATH = '/oauth/authorize'
export const TOKEN_PATH = '/oauth/token'
export const REVOKE_PATH = '/oauth/revoke'
export const PROTECTED_RESOURCE_PATH = '/.well-known/oauth-protected-resource'

export interface IMcpUrls {
  /** OAuth issuer: the admin's own origin. */
  issuer: string
  /** The MCP endpoint URL, exactly as a user enters it in Claude. */
  resource: string
}

/**
 * Issuer and resource from the configured site URL, never from the request's Host header (a forged
 * Host would otherwise end up in tokens and metadata). `null` when the URL is missing, or is not
 * HTTPS outside dev: OAuth over plain HTTP is only tolerated on a developer machine.
 */
export function resolveMcpUrls(siteUrl: string | undefined | null, isDev = false): IMcpUrls | null {
  let url: URL
  try {
    url = new URL(siteUrl ?? '')
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && !(isDev && url.protocol === 'http:'))
    return null
  return { issuer: url.origin, resource: `${url.origin}${MCP_PATH}` }
}

/** Scopes this server advertises and grants: `media:write` only while uploads are enabled. */
export function offeredScopes(uploads: boolean): OAuthScope[] {
  return uploads ? [...OAUTH_SCOPES] : [...DEFAULT_OAUTH_SCOPES]
}

/** Same resource with or without a trailing slash, in any letter case of scheme and host. */
export function isSameResource(a: string, b: string): boolean {
  const normalize = (value: string) => {
    try {
      const url = new URL(value)
      return `${url.origin}${url.pathname.replace(/\/+$/, '')}${url.search}`
    } catch {
      return null
    }
  }
  const left = normalize(a)
  return left !== null && left === normalize(b)
}

/** RFC 9728 document. Claude uses the first `authorization_servers` entry only. */
export function protectedResourceMetadata(urls: IMcpUrls, resourceName: string, scopes: readonly OAuthScope[] = DEFAULT_OAUTH_SCOPES) {
  return {
    resource: urls.resource,
    authorization_servers: [urls.issuer],
    scopes_supported: [...scopes],
    bearer_methods_supported: ['header'],
    resource_name: resourceName
  }
}

/**
 * RFC 8414 document. Claude picks CIMD when it sees both `client_id_metadata_document_supported`
 * and `none` as a token endpoint auth method; there is no registration endpoint on purpose.
 */
export function authorizationServerMetadata(urls: IMcpUrls, scopes: readonly OAuthScope[] = DEFAULT_OAUTH_SCOPES) {
  return {
    issuer: urls.issuer,
    authorization_endpoint: `${urls.issuer}${AUTHORIZE_PATH}`,
    token_endpoint: `${urls.issuer}${TOKEN_PATH}`,
    revocation_endpoint: `${urls.issuer}${REVOKE_PATH}`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [...scopes, OFFLINE_ACCESS_SCOPE],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true
  }
}

/**
 * `WWW-Authenticate` value for a 401 (no or bad token) or a 403 (`insufficient_scope`). `scopes`
 * defaults to the scopes offered while uploads are off.
 */
export function bearerChallenge(urls: IMcpUrls, options: { error?: 'invalid_token' | 'insufficient_scope', description?: string, scopes?: readonly string[] } = {}): string {
  const parts = [
    `resource_metadata="${urls.issuer}${PROTECTED_RESOURCE_PATH}${MCP_PATH}"`,
    `scope="${(options.scopes ?? DEFAULT_OAUTH_SCOPES).join(' ')}"`
  ]
  if (options.error)
    parts.unshift(`error="${options.error}"`)
  if (options.description)
    parts.push(`error_description="${options.description.replace(/["\\]/g, '')}"`)
  return `Bearer ${parts.join(', ')}`
}
