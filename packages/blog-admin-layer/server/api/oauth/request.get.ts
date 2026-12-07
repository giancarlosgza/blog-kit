import type { IAuthorizeParams } from '#admin/server/oauth/flows'
import type { IOAuthRequestInfo } from '#admin/shared/models/oauth'
import { OAuthError } from '#admin/server/oauth/errors'
import { describeAuthorizeRequest, validateAuthorizeRequest } from '#admin/server/oauth/flows'

/**
 * Validates an authorize request for the consent screen and returns what to show: who is asking
 * (the host that serves the client's metadata document), where the code will be sent and the scopes.
 */
export default defineEventHandler(async (event): Promise<IOAuthRequestInfo> => {
  const settings = requireMcp(event)
  const { uid } = await requireStaff(event)
  if (!withinMcpLimit('consent', uid) || !withinMcpLimit('client', mcpClientIp(event)))
    throw createError({ statusCode: 429, statusMessage: 'Too many requests, try again in a minute' })

  try {
    const params = getQuery(event) as IAuthorizeParams
    const client = await resolveOAuthClient(params.client_id, settings)
    return describeAuthorizeRequest(validateAuthorizeRequest(params, client, settings.resource, settings.scopes))
  } catch (error) {
    if (error instanceof OAuthError)
      throw createError({ statusCode: 400, statusMessage: error.message, data: error.toJSON() })
    throw error
  }
})
