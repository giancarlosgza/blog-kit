import type { H3Event } from 'h3'
import type { IMcpAuditEntry } from '#admin/server/mcp/run'
import type { IMcpServerDeps } from '#admin/server/mcp/server'
import type { IMcpMedia, IMcpUploads, McpToolName } from '#admin/server/mcp/tools'
import type { AdminRole } from '#admin/shared/models/admin'
import type { OAuthScope } from '#admin/shared/models/oauth'
import { Buffer } from 'node:buffer'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { buildMcpServer } from '#admin/server/mcp/server'
import { MCP_TOOL_SCOPES } from '#admin/server/mcp/tools'
import { fetchImage } from '#admin/server/mcp/uploads'
import { GRANT_TOUCH_INTERVAL_MS, verifyAccessToken } from '#admin/server/oauth/flows'
import { bearerChallenge } from '#admin/server/oauth/metadata'
import { ADMIN_ROLES } from '#admin/shared/models/admin'

const MAX_BODY_BYTES = 1024 * 1024
// Hop-by-hop and credential headers stay out of the request handed to the MCP SDK
const DROPPED_HEADERS = ['authorization', 'cookie', 'host', 'content-length', 'connection']

const lastTouch = new Map<string, number>()

/**
 * One handler for the process; every request gets a fresh server bound to its caller, handed over
 * through `authInfo.extra`. Nothing is kept between requests and there are no sessions: 2026-07-28
 * requests are answered as plain JSON, 2025-era ones as a single SSE message (the SDK's legacy leg).
 */
const handler = createMcpHandler(context => buildMcpServer(context.authInfo!.extra!.deps as IMcpServerDeps), {
  responseMode: 'json',
  maxRequestBodySize: MAX_BODY_BYTES
})

type ChallengeOptions = Parameters<typeof bearerChallenge>[1]

/** 401 / 403 with the `WWW-Authenticate` challenge that tells Claude where to authorize. */
function challenge(event: H3Event, settings: IMcpSettings, status: 401 | 403, options: ChallengeOptions = {}) {
  setResponseStatus(event, status)
  setResponseHeader(event, 'WWW-Authenticate', bearerChallenge(settings, { scopes: settings.scopes, ...options }))
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return { error: options.error ?? 'unauthorized', error_description: options.description ?? 'Authentication is required' }
}

/**
 * Scopes the request's tool calls need but the token lacks (a legacy batch can hold several calls).
 * With uploads off `upload_image` does not exist, so it is left to the SDK to answer as unknown.
 */
function missingScopes(rawBody: string, granted: OAuthScope[], offered: OAuthScope[]): OAuthScope[] {
  let payload: unknown
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return []
  }
  const messages = Array.isArray(payload) ? payload : [payload]
  const needed = messages
    .filter(message => message?.method === 'tools/call' && typeof message.params?.name === 'string')
    .map(message => MCP_TOOL_SCOPES[message.params.name as McpToolName])
    .filter((scope): scope is OAuthScope => !!scope && offered.includes(scope) && !granted.includes(scope))
  return [...new Set(needed)]
}

/** The public blog's origin, whose own images a body may use besides the media library. */
function blogOrigin(event: H3Event): string | null {
  const config = useRuntimeConfig(event)
  try {
    return new URL((config.blogUrl as string) || (config.public.blogUrl as string)).origin
  } catch {
    // No blog URL configured: only the media library is allowed
    return null
  }
}

/** What `upload_image` needs, or null while uploads are off or there is no media library. */
function mcpUploads(settings: IMcpSettings, media: IMcpMedia | null, grantId: string): IMcpUploads | null {
  if (!settings.uploads || !media)
    return null
  return {
    allowedHosts: settings.allowedImageHosts,
    limit: slug => !withinMcpLimit('uploads', grantId) ? 'connection' : !withinMcpLimit('draftUploads', slug) ? 'draft' : null,
    fetch: fetchImage,
    // Loaded on first use, so the native module stays out of every other request
    process: async data => (await import('#admin/server/mcp/imageProcessor')).processImage(data)
  }
}

function audit(entry: IMcpAuditEntry): void {
  console.log(`[mcp] ${JSON.stringify(entry)}`)
}

/**
 * Remote MCP endpoint (Streamable HTTP, stateless) for AI drafting. Every request carries an
 * OAuth access token issued by this admin for this exact URL; the staff role of the user behind it
 * is checked again on each call, so removing someone from `admins` cuts their connectors off.
 */
export default defineEventHandler(async (event) => {
  const settings = requireMcp(event)

  // No standing SSE stream and no sessions: the 2026-07-28 transport is POST only
  if (event.method !== 'POST') {
    setResponseHeader(event, 'Allow', 'POST')
    throw createError({ statusCode: 405, statusMessage: 'Method Not Allowed' })
  }

  // Server-to-server callers (Claude) send no Origin; a browser must be on the allowlist
  const origin = getHeader(event, 'origin')
  if (origin && !settings.allowedOrigins.includes(origin.toLowerCase()))
    throw createError({ statusCode: 403, statusMessage: 'Origin not allowed' })

  const ip = mcpClientIp(event)
  const authorization = getHeader(event, 'authorization') ?? ''
  const bearer = /^Bearer\s+/i.test(authorization) ? authorization.replace(/^Bearer\s+/i, '').trim() : ''
  if (!bearer)
    return challenge(event, settings, 401)

  const now = Date.now()
  const store = oauthStore()
  const token = await verifyAccessToken(store, bearer, settings.resource, now)
  if (!token) {
    if (!withinMcpLimit('auth', ip))
      throw createError({ statusCode: 429, statusMessage: 'Too Many Requests' })
    return challenge(event, settings, 401, { error: 'invalid_token', description: 'The access token is invalid or expired' })
  }

  // The user must still be staff; one read gives both the role and the name for the history
  const db = workflowDb()
  const admin = (await db.collection('admins').doc(token.uid).get()).data()
  if (!admin || !ADMIN_ROLES.includes(admin.role as AdminRole)) {
    await store.revokeGrant(token.grantId, now)
    return challenge(event, settings, 401, { error: 'invalid_token', description: 'This user no longer has access' })
  }

  if (!withinMcpLimit('mcp', token.grantId))
    throw createError({ statusCode: 429, statusMessage: 'Too Many Requests' })

  if (Number(getHeader(event, 'content-length') ?? 0) > MAX_BODY_BYTES)
    throw createError({ statusCode: 413, statusMessage: 'Payload Too Large' })
  const rawBody = (await readRawBody(event, 'utf8')) ?? ''
  if (Buffer.byteLength(rawBody) > MAX_BODY_BYTES)
    throw createError({ statusCode: 413, statusMessage: 'Payload Too Large' })

  const missing = missingScopes(rawBody, token.scopes, settings.scopes)
  if (missing.length)
    return challenge(event, settings, 403, { error: 'insufficient_scope', description: `This connection lacks the ${missing.join(' ')} scope`, scopes: [...new Set([...token.scopes, ...missing])] })

  if (now - (lastTouch.get(token.grantId) ?? 0) > GRANT_TOUCH_INTERVAL_MS) {
    lastTouch.set(token.grantId, now)
    void store.touchGrant(token.grantId, now)
  }

  const appConfig = useAppConfig().admin
  const media = mcpMedia(event)
  const deps: IMcpServerDeps = {
    db,
    caller: { uid: token.uid, grantId: token.grantId, actor: actorFromAdmin(token.uid, admin) },
    context: {
      widgets: appConfig.widgets ?? {},
      media,
      uploads: mcpUploads(settings, media, token.grantId),
      blogOrigin: blogOrigin(event),
      defaultColor: appConfig.defaultColor,
      adminUrl: settings.issuer
    },
    allowDraft: () => withinMcpLimit('drafts', token.grantId),
    allowMedia: () => withinMcpLimit('media', token.grantId),
    audit,
    name: appConfig.name,
    version: (useRuntimeConfig(event).public.appVersion as string) || '0.0.0'
  }

  const headers = new Headers()
  for (const [name, value] of Object.entries(getRequestHeaders(event))) {
    if (value !== undefined && !DROPPED_HEADERS.includes(name.toLowerCase()))
      headers.set(name, value)
  }

  // The token itself stays out of the SDK: the tools only need who is calling
  const response = await handler.fetch(new Request(settings.resource, { method: 'POST', headers, body: rawBody }), {
    authInfo: {
      token: '',
      clientId: token.clientId,
      scopes: token.scopes,
      expiresAt: Math.floor(token.expiresAt / 1000),
      resource: new URL(settings.resource),
      extra: { deps }
    }
  })
  return sendWebResponse(event, response)
})
