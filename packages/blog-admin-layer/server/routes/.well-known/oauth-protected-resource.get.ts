import { protectedResourceMetadata } from '#admin/server/oauth/metadata'

/** RFC 9728 protected resource metadata (root form); Claude asks for the path-suffixed form first. */
export default defineEventHandler((event) => {
  const settings = requireMcp(event)
  setResponseHeader(event, 'Cache-Control', 'public, max-age=300')
  return protectedResourceMetadata(settings, useAppConfig().admin.name, settings.scopes)
})
