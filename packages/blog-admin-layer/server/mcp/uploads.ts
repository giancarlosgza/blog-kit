import type { IPost } from '@giancarlosgza/blog-core'
import type { Firestore } from 'firebase-admin/firestore'
import type { IMcpCaller, IMcpToolContext } from './tools'
import { Buffer } from 'node:buffer'
import { isIP } from 'node:net'
import { toSlug } from '@giancarlosgza/blog-core'
import { Timestamp } from 'firebase-admin/firestore'
import { SafeFetchError, safeHttpsGet } from '#admin/server/net/safeFetch'
import { addPostEvent } from '#admin/server/utils/postWorkflow'
import { detectImageType } from './images'
import { assertAgentCanEdit, MCP_LIMITS, McpToolError, optionalText, readSlug, requiredText } from './tools'

/**
 * `upload_image`: an agent adds a new image to the media library for one of its own drafts, as
 * the cover or for the body. Everything that can refuse is checked before anything is fetched or
 * stored, in this order: the input, the draft (the `update_draft` gate), the daily caps. The image
 * is then checked by its bytes and re-encoded, stored under a new name (never over a file), and
 * recorded in the post's history so the reviewer sees where it came from.
 */

export type UploadUse = 'cover' | 'body'

export interface IUploadImageInput {
  slug?: unknown
  use?: unknown
  /** An HTTPS URL on an allowed host; needs `credit`. */
  url?: unknown
  /** Base64 image bytes. */
  data?: unknown
  alt?: unknown
  credit?: unknown
}

const FETCH_TIMEOUT_MS = 10_000
const NAME_MAX = 60
const BASE64 = /^[A-Z0-9+/]+={0,2}$/i

let lastStamp = 0

/** `Date.now()`, but never the same twice in this process, so two quick uploads never share a name. */
function uniqueStamp(): number {
  lastStamp = Math.max(Date.now(), lastStamp + 1)
  return lastStamp
}

function isGiven(value: unknown): boolean {
  return value !== undefined && value !== null && value !== ''
}

/** The URL to import: HTTPS on the default port, no credentials, and a host named on the allowlist. */
export function readImageUrl(value: unknown, allowedHosts: string[]): URL {
  if (!allowedHosts.length)
    throw new McpToolError('Importing images by URL is not enabled for this blog. Send the image bytes as data (base64) instead.')
  if (typeof value !== 'string' || value.length > MCP_LIMITS.url)
    throw new McpToolError(`url must be an HTTPS URL of at most ${MCP_LIMITS.url} characters.`)
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw new McpToolError('url is not a valid URL.')
  }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443'))
    throw new McpToolError('url must be a plain https:// URL on the default port, with no user name or password.')
  const host = url.hostname.toLowerCase()
  if (isIP(host.replace(/^\[|\]$/g, '')) || !allowedHosts.includes(host))
    throw new McpToolError(`Images can only be imported from ${allowedHosts.join(', ')}. ${url.hostname} is not one of them.`)
  url.hash = ''
  return url
}

/** Base64 bytes, with or without a `data:` URL prefix (whose declared type is ignored). */
export function readImageData(value: unknown): Buffer {
  if (typeof value !== 'string')
    throw new McpToolError('data must be the image as a base64 string.')
  const encoded = value.replace(/^data:[^,]*;base64,/i, '').replace(/\s+/g, '')
  if (!encoded || encoded.length % 4 !== 0 || !BASE64.test(encoded))
    throw new McpToolError('data is not valid base64.')
  const data = Buffer.from(encoded, 'base64')
  if (data.length > MCP_LIMITS.uploadBytes)
    throw new McpToolError(`The image is larger than ${MCP_LIMITS.uploadBytes / 1024 / 1024} MB.`)
  return data
}

/**
 * Hardened HTTPS GET of an image (see `safeHttpsGet`): private addresses, redirects, other
 * statuses, slow servers and files over `maxBytes` are refused with a message for the agent.
 */
export async function fetchImage(url: URL, maxBytes: number): Promise<Buffer> {
  let response
  try {
    response = await safeHttpsGet(url, { maxBytes, timeoutMs: FETCH_TIMEOUT_MS, headers: { 'accept': 'image/webp,image/png,image/jpeg', 'user-agent': 'blog-kit-admin-mcp' } })
  } catch (error) {
    const reason = error instanceof SafeFetchError ? error.reason : 'network'
    if (reason === 'too_large')
      throw new McpToolError(`The image at ${url.hostname} is larger than ${maxBytes / 1024 / 1024} MB.`)
    if (reason === 'timeout')
      throw new McpToolError(`${url.hostname} took too long to send the image.`)
    if (reason === 'blocked')
      throw new McpToolError(`${url.hostname} resolves to a private or reserved address and cannot be fetched.`)
    console.log(`[mcp] image fetch failed for ${url.host}: ${(error as Error)?.message ?? error}`)
    throw new McpToolError(`Could not download the image from ${url.hostname}.`)
  }
  if (response.status >= 300 && response.status < 400)
    throw new McpToolError(`${url.hostname} answered with a redirect (HTTP ${response.status}), which is not followed. Send the final URL of the image file.`)
  if (response.status !== 200)
    throw new McpToolError(`${url.hostname} answered with HTTP ${response.status}.`)
  return response.body
}

/** A readable file name: the URL's own file name, else the alt text, as a slug. */
function fileBase(source: URL | null, alt: string): string {
  const last = source?.pathname.split('/').pop() ?? ''
  let name = ''
  try {
    name = decodeURIComponent(last).replace(/\.[^.]*$/, '')
  } catch {
    // An undecodable name falls back to the alt text
  }
  const base = toSlug(name) || toSlug(alt)
  return base.slice(0, NAME_MAX).replace(/-+$/, '') || 'image'
}

function eventNote(use: UploadUse, path: string, source: URL | null, credit: string | undefined): string {
  return [
    `${use === 'cover' ? 'Cover' : 'Body'} image added by an AI agent over MCP: ${path}.`,
    `Source: ${source ? source.hostname : 'image bytes sent by the agent'}.`,
    credit ? `Credit: ${credit}` : 'No credit given.'
  ].join(' ')
}

export async function uploadImage(db: Firestore, caller: IMcpCaller, input: IUploadImageInput, context: IMcpToolContext) {
  const { uploads, media } = context
  if (!uploads || !media)
    throw new McpToolError('Adding images is not enabled for this blog. Use an image from list_media instead.')

  // 1. Input
  const slug = readSlug(input.slug)
  if (input.use !== 'cover' && input.use !== 'body')
    throw new McpToolError('use must be "cover" (sets the draft\'s cover) or "body" (returns a url to place in the body).')
  const use: UploadUse = input.use
  const alt = requiredText(input.alt, 'alt', MCP_LIMITS.imageAlt)
  if (isGiven(input.url) === isGiven(input.data))
    throw new McpToolError('Send exactly one of url (an HTTPS URL to import) or data (the image as base64).')
  const source = isGiven(input.url) ? readImageUrl(input.url, uploads.allowedHosts) : null
  const credit = source
    ? requiredText(input.credit, 'credit', MCP_LIMITS.shortText)
    : optionalText(input.credit, 'credit', MCP_LIMITS.shortText) || undefined
  const sent = source ? null : readImageData(input.data)

  // 2. The draft: the agent's own, draft or changes, not live
  const ref = db.collection('posts').doc(slug)
  const snap = await ref.get()
  if (!snap.exists)
    throw new McpToolError(`No post with the slug "${slug}". Create the draft first.`)
  assertAgentCanEdit(snap.data() as IPost, caller, 'add an image to this post')

  // 3. Daily caps
  const capped = uploads.limit(slug)
  if (capped === 'connection')
    throw new McpToolError('The daily limit of images for this connection is used up. Try again tomorrow, or use an image from list_media.')
  if (capped === 'draft')
    throw new McpToolError('The daily limit of images for this draft is used up. Try again tomorrow, or use an image from list_media.')

  // 4. The bytes, checked by their magic bytes before decoding
  const original = sent ?? await uploads.fetch(source!, MCP_LIMITS.uploadBytes)
  if (!detectImageType(original))
    throw new McpToolError('The file is not a JPEG, PNG or WebP image. SVG, GIF and other formats are not accepted.')
  const image = await uploads.process(original)

  // 5. Stored under a new name, in the folder the editor uses for this kind of image
  const path = `${use === 'cover' ? 'covers' : 'posts'}/${slug}/${fileBase(source, alt)}-${uniqueStamp()}.webp`
  const { url } = await media.store(path, image.data, {
    contentType: image.contentType,
    metadata: {
      uploadedBy: caller.uid,
      grantId: caller.grantId,
      via: 'mcp',
      ...(source ? { sourceUrl: source.href } : {}),
      ...(credit ? { credit } : {})
    }
  })

  // 6. Cover fields and the history entry, with the gate checked again in the transaction. If the
  // draft changed state since step 2 the file stays in the library, unused, for a person to remove
  const at = await db.runTransaction(async (tx) => {
    const postSnap = await tx.get(ref)
    if (!postSnap.exists)
      throw new McpToolError(`No post with the slug "${slug}".`)
    assertAgentCanEdit(postSnap.data() as IPost, caller, 'add an image to this post')
    const now = Timestamp.now()
    if (use === 'cover')
      tx.update(ref, { imageURL: url, imagePath: path, imageAlt: alt, updatedAt: now })
    addPostEvent(tx, ref, { type: 'image_added', note: eventNote(use, path, source, credit), actor: caller.actor }, now)
    return now
  })

  return {
    slug,
    use,
    url,
    path,
    contentType: image.contentType,
    sizeBytes: image.data.length,
    width: image.width,
    height: image.height,
    ...(use === 'cover'
      ? { coverSet: true, revision: at.toMillis() }
      : { next: 'Place it in the body with update_draft as <img src="<url>" alt="<alt text>">.' })
  }
}
