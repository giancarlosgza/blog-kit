import { OAuthError } from '#admin/server/oauth/errors'
import { exchangeAuthorizationCode, refreshTokens } from '#admin/server/oauth/flows'

/**
 * OAuth token endpoint for public clients (PKCE, no client secret): `authorization_code` and
 * `refresh_token` grants, form-encoded as RFC 6749 requires.
 */
export default defineEventHandler(async (event) => {
  requireMcp(event)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, 'Pragma', 'no-cache')

  try {
    if (!withinMcpLimit('token', mcpClientIp(event)))
      throw tooManyRequests()
    if (!(getHeader(event, 'content-type') ?? '').toLowerCase().startsWith('application/x-www-form-urlencoded'))
      throw new OAuthError('invalid_request', 'The token endpoint only accepts application/x-www-form-urlencoded')

    const body = (await readBody<Record<string, unknown>>(event)) ?? {}
    const store = oauthStore()
    const now = Date.now()

    switch (body.grant_type) {
      case 'authorization_code':
        return await exchangeAuthorizationCode(store, {
          code: body.code,
          clientId: body.client_id,
          redirectUri: body.redirect_uri,
          codeVerifier: body.code_verifier,
          resource: body.resource
        }, now)
      case 'refresh_token':
        return await refreshTokens(store, {
          refreshToken: body.refresh_token,
          clientId: body.client_id,
          scope: body.scope,
          resource: body.resource
        }, now)
      default:
        throw new OAuthError('unsupported_grant_type', 'grant_type must be authorization_code or refresh_token')
    }
  } catch (error) {
    return sendOAuthError(event, error)
  }
})
