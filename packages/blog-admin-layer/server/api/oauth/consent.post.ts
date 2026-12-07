import type { IAuthorizeParams } from '#admin/server/oauth/flows'
import { OAuthError } from '#admin/server/oauth/errors'
import { approveAuthorizeRequest, denyAuthorizeRequest, validateAuthorizeRequest } from '#admin/server/oauth/flows'

/**
 * The staff user's answer on the consent screen. Everything is validated again from the raw
 * authorize parameters (nothing is kept between the screen and this call), then the browser is
 * sent back to the client with a single-use code, or with `access_denied`.
 *
 * CSRF: the call must come from the admin's own origin, and the session cookie is SameSite=Lax.
 */
export default defineEventHandler(async (event): Promise<{ redirectTo: string }> => {
  const settings = requireMcp(event)
  assertSameOrigin(event, true)
  const { uid } = await requireStaff(event)
  if (!withinMcpLimit('consent', uid))
    throw createError({ statusCode: 429, statusMessage: 'Too many requests, try again in a minute' })

  const body = await readBody<{ params?: IAuthorizeParams, approve?: unknown }>(event)
  if (!body?.params || typeof body.params !== 'object' || typeof body.approve !== 'boolean')
    throw createError({ statusCode: 400, statusMessage: 'Invalid consent request' })

  try {
    const client = await resolveOAuthClient(body.params.client_id, settings)
    const request = validateAuthorizeRequest(body.params, client, settings.resource, settings.scopes)
    if (!body.approve)
      return { redirectTo: denyAuthorizeRequest(request, settings.issuer) }

    console.log(`[oauth] ${uid} approved ${client.clientHost} for ${request.scopes.join(' ')}`)
    return { redirectTo: await approveAuthorizeRequest(oauthStore(), request, uid, settings.issuer, Date.now()) }
  } catch (error) {
    if (error instanceof OAuthError)
      throw createError({ statusCode: 400, statusMessage: error.message, data: error.toJSON() })
    throw error
  }
})
