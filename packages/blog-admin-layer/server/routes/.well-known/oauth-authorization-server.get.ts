import { authorizationServerMetadata } from '#admin/server/oauth/metadata'

/** RFC 8414 authorization server metadata; the issuer is the admin's own origin. */
export default defineEventHandler((event) => {
  const settings = requireMcp(event)
  setResponseHeader(event, 'Cache-Control', 'public, max-age=300')
  return authorizationServerMetadata(settings, settings.scopes)
})
