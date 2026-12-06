/** RFC 6749 error codes this server returns. */
export type OAuthErrorCode
  = | 'invalid_request'
    | 'invalid_client'
    | 'invalid_grant'
    | 'invalid_scope'
    | 'invalid_target'
    | 'unsupported_grant_type'
    | 'unsupported_response_type'
    | 'access_denied'
    | 'slow_down'

/** Thrown by the OAuth logic; the routes turn it into the JSON error body the spec defines. */
export class OAuthError extends Error {
  constructor(public readonly code: OAuthErrorCode, description: string, public readonly status = 400) {
    super(description)
    this.name = 'OAuthError'
  }

  toJSON(): { error: OAuthErrorCode, error_description: string } {
    return { error: this.code, error_description: this.message }
  }
}
