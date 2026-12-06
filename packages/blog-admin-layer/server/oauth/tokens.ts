import { Buffer } from 'node:buffer'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/** Prefixes make a leaked credential recognisable (secret scanners, logs). */
export const TOKEN_PREFIX = { access: 'bkat_', refresh: 'bkrt_', code: 'bkac_' } as const
export type TokenKind = keyof typeof TOKEN_PREFIX

export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000
/** Sliding: every refresh pushes the grant and its new refresh token this far ahead. */
export const REFRESH_TOKEN_TTL_MS = 60 * 24 * 60 * 60 * 1000
export const AUTH_CODE_TTL_MS = 60 * 1000
/** A refresh token that was just rotated can be replayed this long (Claude retrying a lost response). */
export const REFRESH_REUSE_GRACE_MS = 60 * 1000

/** 256 bits of randomness, base64url, behind the kind prefix. */
export function generateToken(kind: TokenKind): string {
  return `${TOKEN_PREFIX[kind]}${randomBytes(32).toString('base64url')}`
}

/** Tokens are stored and looked up by this hash only; the plain value never reaches Firestore. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function hasTokenPrefix(token: string, kind: TokenKind): boolean {
  return token.startsWith(TOKEN_PREFIX[kind]) && token.length > TOKEN_PREFIX[kind].length + 20
}

const VERIFIER_PATTERN = /^[\w.~-]{43,128}$/
const CHALLENGE_PATTERN = /^[\w-]{43}$/

/** A base64url SHA-256 digest is exactly 43 characters. */
export function isValidCodeChallenge(challenge: unknown): challenge is string {
  return typeof challenge === 'string' && CHALLENGE_PATTERN.test(challenge)
}

/** PKCE S256 (RFC 7636): BASE64URL(SHA256(verifier)) must equal the challenge from the authorize step. */
export function verifyPkce(verifier: unknown, challenge: string): boolean {
  if (typeof verifier !== 'string' || !VERIFIER_PATTERN.test(verifier))
    return false
  const computed = Buffer.from(createHash('sha256').update(verifier).digest('base64url'))
  const expected = Buffer.from(challenge)
  return computed.length === expected.length && timingSafeEqual(computed, expected)
}
