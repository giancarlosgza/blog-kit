import { revokeByToken } from '#admin/server/oauth/flows'

/** RFC 7009 revocation: either token ends the whole connection. Always 200, even for unknown tokens. */
export default defineEventHandler(async (event) => {
  requireMcp(event)
  setResponseHeader(event, 'Cache-Control', 'no-store')

  try {
    if (!withinMcpLimit('token', mcpClientIp(event)))
      throw tooManyRequests()
    const body = (await readBody<Record<string, unknown>>(event)) ?? {}
    await revokeByToken(oauthStore(), body.token, Date.now())
    return {}
  } catch (error) {
    return sendOAuthError(event, error)
  }
})
