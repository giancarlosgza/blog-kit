import type { H3Event } from 'h3'
import type { ClientResolver } from '#admin/server/oauth/cimd'
import type { IMcpUrls } from '#admin/server/oauth/metadata'
import type { IOAuthStore } from '#admin/server/oauth/store'
import type { OAuthScope } from '#admin/shared/models/oauth'
import { getApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { createClientResolver } from '#admin/server/oauth/cimd'
import { OAuthError } from '#admin/server/oauth/errors'
import { createFirestoreOAuthStore } from '#admin/server/oauth/firestoreStore'
import { offeredScopes, resolveMcpUrls } from '#admin/server/oauth/metadata'
import { createRateLimiter } from '#admin/server/oauth/rateLimit'

export interface IMcpSettings extends IMcpUrls {
  /** Browser origins allowed on `/api/mcp`, besides the admin's own. */
  allowedOrigins: string[]
  /** Hosts whose client metadata documents are accepted. */
  allowedClientHosts: string[]
  /** Whether agents may add images (`upload_image`, scope `media:write`). */
  uploads: boolean
  /** Hosts `upload_image` may import a URL from; empty means bytes only. */
  allowedImageHosts: string[]
  /** Scopes advertised and granted: `media:write` only with uploads on. */
  scopes: OAuthScope[]
}

const DEFAULT_CLIENT_HOSTS = ['claude.ai', 'claude.com']

function parseList(value: unknown): string[] {
  return typeof value === 'string' ? value.split(',').map(item => item.trim().toLowerCase()).filter(Boolean) : []
}

/** Runtime config flags arrive as booleans from `nuxt.config` and as strings from the environment. */
function isOn(value: unknown): boolean {
  return value === true || value === 'true'
}

/** MCP settings, or `null` when the feature is off or the site URL cannot serve as an OAuth issuer. */
export function mcpSettings(event: H3Event): IMcpSettings | null {
  const config = useRuntimeConfig(event).mcp as { enabled?: unknown, allowedOrigins?: unknown, allowedClientHosts?: unknown, uploads?: unknown, allowedImageHosts?: unknown } | undefined
  if (!config || !isOn(config.enabled))
    return null
  const urls = resolveMcpUrls(adminSiteUrl(event), import.meta.dev)
  if (!urls)
    return null
  // An empty NUXT_MCP_ALLOWED_CLIENT_HOSTS must not lock every client out
  const clientHosts = parseList(config.allowedClientHosts)
  const uploads = isOn(config.uploads)
  return {
    ...urls,
    allowedOrigins: [urls.issuer.toLowerCase(), ...parseList(config.allowedOrigins)],
    // Any client host in dev, so local tools (MCP Inspector) can connect
    allowedClientHosts: import.meta.dev ? ['*'] : clientHosts.length ? clientHosts : DEFAULT_CLIENT_HOSTS,
    uploads,
    // Exact host names only: unlike client hosts there is no `*`, and none in dev either
    allowedImageHosts: uploads ? parseList(config.allowedImageHosts).filter(host => host !== '*') : [],
    scopes: offeredScopes(uploads)
  }
}

/** Every MCP and OAuth route starts here: with the feature off they do not exist (404). */
export function requireMcp(event: H3Event): IMcpSettings {
  const settings = mcpSettings(event)
  if (!settings)
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  return settings
}

let store: IOAuthStore | undefined
export function oauthStore(): IOAuthStore {
  store ??= createFirestoreOAuthStore(getFirestore(getApp()))
  return store
}

let resolver: ClientResolver | undefined
/** Loads (and caches) a client's metadata document. */
export function resolveOAuthClient(clientId: unknown, settings: IMcpSettings) {
  resolver ??= createClientResolver()
  return resolver(clientId, settings.allowedClientHosts)
}

const MINUTE = 60 * 1000
const limiters = {
  /** Token and revoke endpoints, per IP. */
  token: createRateLimiter(30, MINUTE),
  /** Consent screen loads and approvals, per user. */
  consent: createRateLimiter(20, MINUTE),
  /** Client metadata lookups, per IP: each one can trigger an outbound fetch. */
  client: createRateLimiter(20, MINUTE),
  /** MCP requests, per grant. */
  mcp: createRateLimiter(120, MINUTE),
  /** Failed bearer tokens, per IP. */
  auth: createRateLimiter(30, MINUTE),
  /** Drafts created, per grant and day. */
  drafts: createRateLimiter(20, 24 * 60 * MINUTE),
  /** Images shown by `get_media`, per grant and hour: each one downloads up to 1 MB from Storage. */
  media: createRateLimiter(60, 60 * MINUTE),
  /** Images added by `upload_image`, per grant and day. */
  uploads: createRateLimiter(10, 24 * 60 * MINUTE),
  /** Images added by `upload_image`, per draft (slug) and day, whichever connection adds them. */
  draftUploads: createRateLimiter(5, 24 * 60 * MINUTE)
}

export type McpLimit = keyof typeof limiters

export function withinMcpLimit(limit: McpLimit, key: string): boolean {
  return limiters[limit](key)
}

/** Client address behind nginx (`X-Forwarded-For` is set by the blog-deploy site config). */
export function mcpClientIp(event: H3Event): string {
  return getRequestIP(event, { xForwardedFor: true }) || 'unknown'
}

/** OAuth error body (RFC 6749 section 5.2); anything unexpected becomes a plain 500. */
export function sendOAuthError(event: H3Event, error: unknown) {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  if (error instanceof OAuthError) {
    setResponseStatus(event, error.status)
    return error.toJSON()
  }
  console.log('[oauth] unexpected error', error)
  setResponseStatus(event, 500)
  return { error: 'server_error', error_description: 'Internal server error' }
}

export function tooManyRequests(): OAuthError {
  return new OAuthError('slow_down', 'Too many requests, try again in a minute', 429)
}
