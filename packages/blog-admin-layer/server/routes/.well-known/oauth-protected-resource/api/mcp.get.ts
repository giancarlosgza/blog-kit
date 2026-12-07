import { protectedResourceMetadata } from '#admin/server/oauth/metadata'

/**
 * RFC 9728 path-suffixed form, `/.well-known/oauth-protected-resource/api/mcp`: the well-known
 * prefix followed by the MCP endpoint's own path. Claude asks for this one before the root form.
 */
export default defineEventHandler((event) => {
  const settings = requireMcp(event)
  setResponseHeader(event, 'Cache-Control', 'public, max-age=300')
  return protectedResourceMetadata(settings, useAppConfig().admin.name, settings.scopes)
})
