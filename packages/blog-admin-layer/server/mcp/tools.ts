import type { IPost, IPostActor, PostStatus, WidgetDescriptor } from '@giancarlosgza/blog-core'
import type { Firestore } from 'firebase-admin/firestore'
import type { Buffer } from 'node:buffer'
import type { IMediaFile, MediaUsageMap } from '#admin/shared/models/media'
import type { OAuthScope } from '#admin/shared/models/oauth'
import type { IProcessedImage } from './images'
import { SEO_DESCRIPTION_MAX, SEO_TITLE_MAX, toDateMs, toSlug } from '@giancarlosgza/blog-core'
import { sanitizePostHtmlWithPolicy } from '@giancarlosgza/blog-core/sanitize'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { addPostEvent, submitPostForReview } from '#admin/server/utils/postWorkflow'
import { agentMediaPath } from '#admin/shared/utils/media'
import { isPostStatus, resolvePostStatus, REVIEW_NOTE_MAX } from '#admin/shared/utils/post-status'
import { normalizeWidgetProps } from '#admin/shared/utils/widget-props'

/**
 * The MCP tools as plain functions over Firestore, so they run in unit tests without the SDK or
 * Nitro. Nothing here can publish, schedule, unpublish or delete, and no function writes
 * `isPublished`, `publishAt` or `postContents`: an agent only ever produces hidden drafts.
 * Adding an image is in `uploads.ts`; no tool deletes, replaces or moves a file.
 */

/** A refusal the agent should read and act on (bad input, wrong state); shown as the tool result. */
export class McpToolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'McpToolError'
  }
}

export interface IMcpCaller {
  uid: string
  grantId: string
  /** The staff user who approved the connection; history shows them as the actor. */
  actor: IPostActor
}

/** Access to the media library, injected so the tools run without Storage in tests. */
export interface IMcpMedia {
  bucket: string
  /** Every file in the media folders (all of them; the tools narrow it to the agent folders). */
  list: () => Promise<IMediaFile[]>
  usage: () => Promise<MediaUsageMap>
  /** The object's bytes; refuses (`McpToolError`) an object larger than `maxBytes` before downloading it. */
  read: (path: string, maxBytes: number) => Promise<{ data: Buffer, contentType: string | null }>
  /**
   * Stores a new object with a download token and returns its tokenized URL. Never overwrites: an
   * object already at `path` makes it fail. Only `upload_image` calls it.
   */
  store: (path: string, data: Buffer, options: { contentType: string, metadata: Record<string, string> }) => Promise<{ url: string }>
}

/** What `upload_image` needs besides the media library, injected like it. */
export interface IMcpUploads {
  /** Hosts an image may be imported from by URL; empty means bytes (`data`) only. */
  allowedHosts: string[]
  /** Counts one upload for the connection and for the draft; names the daily cap already used up, if one is. */
  limit: (slug: string) => 'connection' | 'draft' | null
  /** The image at an HTTPS URL, at most `maxBytes`; refuses (`McpToolError`) anything else. */
  fetch: (url: URL, maxBytes: number) => Promise<Buffer>
  /** Checks and re-encodes an image to WebP; refuses (`McpToolError`) what is not a usable JPEG, PNG or WebP. */
  process: (data: Buffer) => Promise<IProcessedImage>
}

export interface IMcpToolContext {
  /** The site's widgets (`admin.widgets` in the app config). */
  widgets: Record<string, WidgetDescriptor>
  /** The media library; null when no Storage bucket is configured. */
  media: IMcpMedia | null
  /** Adding images; null while uploads are off (`NUXT_MCP_UPLOADS`) or there is no media library. */
  uploads: IMcpUploads | null
  /** The public blog's origin, whose own images a body may also use; null when not configured. */
  blogOrigin: string | null
  /** Accent color for new posts when the agent gives none. */
  defaultColor: string
  /** The admin's origin, for links back to the editor. */
  adminUrl: string
}

/** Scope each tool needs; the endpoint answers 403 `insufficient_scope` before the tool runs. */
export const MCP_TOOL_SCOPES = {
  list_posts: 'posts:read',
  get_post: 'posts:read',
  list_tags: 'posts:read',
  list_series: 'posts:read',
  list_widgets: 'posts:read',
  list_media: 'posts:read',
  get_media: 'posts:read',
  create_draft: 'posts:write',
  update_draft: 'posts:write',
  submit_for_review: 'posts:write',
  /** Registered only while uploads are on. */
  upload_image: 'media:write'
} as const satisfies Record<string, OAuthScope>

export type McpToolName = keyof typeof MCP_TOOL_SCOPES

export const MCP_LIMITS = {
  title: 150,
  shortText: 300,
  slug: 96,
  /** Characters of HTML accepted as a body (Firestore documents cap at 1 MiB). */
  body: 300_000,
  /** Characters of HTML returned by `get_post` before truncating. */
  bodyRead: 120_000,
  tags: 8,
  /** Characters of an image URL an agent sends. */
  url: 2048,
  /** Characters of cover alt text, as in the editor's SEO card. */
  imageAlt: 160,
  /** Bytes of one image returned by `get_media`. */
  mediaRead: 1024 * 1024,
  /** Bytes of an image `upload_image` imports by URL (`data` is bounded by the endpoint's 1 MiB request cap). */
  uploadBytes: 5 * 1024 * 1024,
  pageSize: 50,
  /** Posts read to build a `list_posts` page; blogs beyond this need a real paged query. */
  scan: 1000
} as const

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const EDITABLE_STATUSES: PostStatus[] = ['draft', 'changes']

function toIso(value: unknown): string | null {
  const ms = toDateMs(value as never)
  return ms ? new Date(ms).toISOString() : null
}

function summarize(slug: string, post: IPost) {
  return {
    slug,
    title: post.title ?? '',
    shortText: post.shortText ?? '',
    status: resolvePostStatus(post),
    isPublished: post.isPublished === true,
    tags: Array.isArray(post.tags) ? post.tags : [],
    seriesSlug: post.seriesSlug ?? null,
    seriesOrder: post.seriesOrder ?? null,
    authorName: post.authorName || post.author || null,
    createdAt: toIso(post.createdAt),
    updatedAt: toIso(post.updatedAt)
  }
}

// ---------- input checks ----------

export function optionalText(value: unknown, label: string, max: number): string | undefined {
  if (value === undefined || value === null)
    return undefined
  if (typeof value !== 'string')
    throw new McpToolError(`${label} must be a string.`)
  const text = value.trim()
  if (text.length > max)
    throw new McpToolError(`${label} must be ${max} characters or fewer (got ${text.length}).`)
  return text
}

export function requiredText(value: unknown, label: string, max: number): string {
  const text = optionalText(value, label, max)
  if (!text)
    throw new McpToolError(`${label} is required.`)
  return text
}

export function readSlug(value: unknown): string {
  const slug = typeof value === 'string' ? value.trim() : ''
  if (!slug || slug.length > MCP_LIMITS.slug || toSlug(slug) !== slug)
    throw new McpToolError(`slug must be lowercase letters, digits and hyphens, at most ${MCP_LIMITS.slug} characters (e.g. "${toSlug(slug || 'my new post') || 'my-new-post'}").`)
  return slug
}

function readColor(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '')
    return undefined
  if (typeof value !== 'string' || !HEX_COLOR.test(value.trim()))
    throw new McpToolError('color must be a hex color such as #6366f1.')
  return value.trim().toLowerCase()
}

async function readTags(db: Firestore, value: unknown): Promise<string[] | undefined> {
  if (value === undefined || value === null)
    return undefined
  if (!Array.isArray(value) || value.some(tag => typeof tag !== 'string'))
    throw new McpToolError('tags must be an array of tag names.')
  const tags = [...new Set((value as string[]).map(tag => tag.trim()).filter(Boolean))]
  if (tags.length > MCP_LIMITS.tags)
    throw new McpToolError(`Use at most ${MCP_LIMITS.tags} tags.`)
  if (tags.some(tag => tag.includes('/')))
    throw new McpToolError('Tag names cannot contain "/".')

  const snaps = await Promise.all(tags.map(tag => db.collection('tags').doc(tag).get()))
  const missing = tags.filter((_, index) => !snaps[index]!.exists)
  if (missing.length)
    throw new McpToolError(`Unknown tag(s): ${missing.join(', ')}. Only existing tags can be used; call list_tags for the names (they are case-sensitive).`)
  return tags
}

async function readSeries(db: Firestore, slugValue: unknown, orderValue: unknown): Promise<{ seriesSlug?: string, seriesOrder?: number }> {
  if (slugValue === undefined || slugValue === null || slugValue === '') {
    if (orderValue !== undefined && orderValue !== null)
      throw new McpToolError('seriesOrder needs a seriesSlug.')
    return {}
  }
  if (typeof slugValue !== 'string' || slugValue.includes('/'))
    throw new McpToolError('seriesSlug must be the slug of an existing series.')
  const seriesSlug = slugValue.trim()
  if (!(await db.collection('series').doc(seriesSlug).get()).exists)
    throw new McpToolError(`Unknown series "${seriesSlug}". Only existing series can be used; call list_series for the slugs.`)

  if (orderValue === undefined || orderValue === null)
    return { seriesSlug }
  if (typeof orderValue !== 'number' || !Number.isInteger(orderValue) || orderValue < 1 || orderValue > 999)
    throw new McpToolError('seriesOrder must be a whole number from 1 (the part number within the series).')
  return { seriesSlug, seriesOrder: orderValue }
}

/** Files an agent may see and use: the agent folders, and only files with a download URL to store. */
export async function agentMediaFiles(media: IMcpMedia): Promise<(IMediaFile & { url: string })[]> {
  const files = await media.list()
  return files.filter((file): file is IMediaFile & { url: string } => !!file.url && agentMediaPath(file.url, media.bucket) === file.path)
}

/**
 * Resolves an image URL an agent sent for a draft field to a file in the media library. The
 * listing's own URL is what gets stored, so a stale or hand-edited token never reaches a post.
 */
export async function resolveAgentImage(context: IMcpToolContext, url: string, label: string): Promise<{ url: string, path: string }> {
  if (!context.media)
    throw new McpToolError(`${label} cannot be set: this blog has no media library configured.`)
  const path = agentMediaPath(url, context.media.bucket)
  if (!path)
    throw new McpToolError(`${label} must be the url of an image in this blog's media library (covers, posts or seo folders). Call list_media and copy a url from it.`)
  const file = (await agentMediaFiles(context.media)).find(candidate => candidate.path === path)
  if (!file)
    throw new McpToolError(`${label} points at ${path}, which is not in the media library. Call list_media for the files that exist.`)
  if (!file.contentType?.startsWith('image/'))
    throw new McpToolError(`${label} points at ${path}, which is not an image. Call list_media and pick an image.`)
  return { url: file.url, path }
}

/** Cover fields to write: `imageURL`, `imagePath` and `imageAlt`. `coverAlt` is required with `coverUrl`. */
async function readCover(input: { coverUrl?: unknown, coverAlt?: unknown }, context: IMcpToolContext) {
  const url = optionalText(input.coverUrl, 'coverUrl', MCP_LIMITS.url)
  const alt = optionalText(input.coverAlt, 'coverAlt', MCP_LIMITS.imageAlt)
  if (!url)
    return { url, alt }
  if (!alt)
    throw new McpToolError('coverAlt is required with coverUrl: describe what the image shows for readers who cannot see it.')
  const image = await resolveAgentImage(context, url, 'coverUrl')
  return { url, alt, fields: { imageURL: image.url, imagePath: image.path, imageAlt: alt } }
}

/**
 * Cleans an agent's HTML: the publish sanitizer, plus images limited to the site's own media and
 * widget placeholders checked against the site's descriptors. What was removed comes back as
 * warnings so the agent (and the reviewer) knows the draft differs from what was sent.
 */
export function prepareAgentBody(html: unknown, context: IMcpToolContext): { contents: string, warnings: string[] } {
  if (typeof html !== 'string' || !html.trim())
    throw new McpToolError('body is required: the post as an HTML string.')
  if (html.length > MCP_LIMITS.body)
    throw new McpToolError(`body is too long (${html.length} characters, the limit is ${MCP_LIMITS.body}).`)

  const report = sanitizePostHtmlWithPolicy(html, {
    allowImage: src => agentMediaPath(src, context.media?.bucket) !== null || (!!context.blogOrigin && src.startsWith(`${context.blogOrigin}/`)),
    resolveWidget: (key, props) => {
      const descriptor = Object.hasOwn(context.widgets, key) ? context.widgets[key] : undefined
      if (!descriptor)
        return null
      let parsed: unknown
      try {
        parsed = JSON.parse(props)
      } catch {
        parsed = {}
      }
      const form = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
      return JSON.stringify(normalizeWidgetProps(descriptor, form))
    }
  })

  if (!report.html.replace(/<[^>]+>/g, '').trim() && !report.html.includes('data-blog-widget') && !report.html.includes('<img'))
    throw new McpToolError('body has no content left after sanitizing. Send plain article HTML (p, h2, h3, ul, ol, blockquote, pre, code, a, table).')

  const warnings: string[] = []
  if (report.droppedImages.length)
    warnings.push(`Removed ${report.droppedImages.length} image(s) that are not in this blog's media library (covers, posts or seo folders); call list_media for the URLs you can use.`)
  if (report.droppedWidgets.length)
    warnings.push(`Removed unknown widget(s): ${[...new Set(report.droppedWidgets)].join(', ')}. Call list_widgets for the valid keys.`)
  return { contents: report.html, warnings }
}

/** The one gate for every write to an existing post, and for adding an image to one. */
export function assertAgentCanEdit(post: IPost, caller: IMcpCaller, action: string): void {
  if (post.isPublished === true)
    throw new McpToolError(`Cannot ${action}: this post is live. Changes to live posts are made by a person in the admin.`)
  const status = resolvePostStatus(post)
  if (!EDITABLE_STATUSES.includes(status))
    throw new McpToolError(`Cannot ${action}: the post is ${status}. Only posts that are draft or changes (changes requested) can be edited.`)
  if (!post.authorUuid || post.authorUuid !== caller.uid)
    throw new McpToolError(`Cannot ${action}: this post belongs to another author.`)
}

/** Concurrency token: the newer of the metadata and the draft body save times (the editor saves them separately). */
function revisionOf(post: IPost | undefined, draft: { updatedAt?: unknown } | undefined): number {
  return Math.max(toDateMs(post?.updatedAt as never) ?? 0, toDateMs(draft?.updatedAt as never) ?? 0)
}

// ---------- read tools ----------

export async function listPosts(db: Firestore, input: { status?: unknown, tag?: unknown, limit?: unknown, cursor?: unknown } = {}) {
  if (input.status !== undefined && !isPostStatus(input.status))
    throw new McpToolError('status must be one of draft, review, changes, scheduled, published.')
  if (input.tag !== undefined && typeof input.tag !== 'string')
    throw new McpToolError('tag must be a tag name.')
  const limit = typeof input.limit === 'number' && Number.isInteger(input.limit) ? Math.min(Math.max(input.limit, 1), MCP_LIMITS.pageSize) : 20
  const offset = typeof input.cursor === 'string' && /^\d+$/.test(input.cursor) ? Number(input.cursor) : 0

  const snap = await db.collection('posts')
    .select('title', 'shortText', 'status', 'isPublished', 'tags', 'seriesSlug', 'seriesOrder', 'authorName', 'author', 'createdAt', 'updatedAt')
    .limit(MCP_LIMITS.scan)
    .get()

  // Sorted in memory: legacy posts store dates as numbers, newer ones as Timestamps
  const posts = snap.docs
    .map(doc => summarize(doc.id, doc.data() as IPost))
    .filter(post => (input.status === undefined || post.status === input.status) && (input.tag === undefined || post.tags.includes(input.tag as string)))
    .sort((a, b) => (b.updatedAt ?? b.createdAt ?? '').localeCompare(a.updatedAt ?? a.createdAt ?? ''))

  const page = posts.slice(offset, offset + limit)
  return {
    posts: page,
    total: posts.length,
    nextCursor: offset + limit < posts.length ? String(offset + limit) : null
  }
}

export async function getPost(db: Firestore, input: { slug?: unknown, version?: unknown }) {
  const slug = readSlug(input.slug)
  if (input.version !== undefined && input.version !== 'draft' && input.version !== 'published')
    throw new McpToolError('version must be "draft" or "published".')

  const [postSnap, draftSnap, contentSnap] = await Promise.all([
    db.collection('posts').doc(slug).get(),
    db.collection('postDrafts').doc(slug).get(),
    db.collection('postContents').doc(slug).get()
  ])
  if (!postSnap.exists)
    throw new McpToolError(`No post with the slug "${slug}".`)

  const post = postSnap.data() as IPost
  const draft = draftSnap.exists ? draftSnap.data() : undefined
  const published = contentSnap.exists ? contentSnap.data() : undefined
  // Same preference as the editor: the working draft, else the published body
  const source = input.version === 'published' ? (published ? 'published' : 'none') : (draft ? 'draft' : published ? 'published' : 'none')
  const body: string = (source === 'draft' ? draft?.contents : source === 'published' ? published?.contents : '') ?? ''

  return {
    ...summarize(slug, post),
    seoTitle: post.seoTitle ?? null,
    seoDescription: post.seoDescription ?? null,
    color: post.color ?? null,
    imageURL: post.imageURL ?? null,
    imageAlt: post.imageAlt ?? null,
    ogImageURL: post.ogImageURL ?? null,
    bodySource: source,
    body: body.slice(0, MCP_LIMITS.bodyRead),
    bodyTruncated: body.length > MCP_LIMITS.bodyRead,
    /** Pass as `ifUpdatedAt` to update_draft. */
    revision: revisionOf(post, draft)
  }
}

export async function listTags(db: Firestore) {
  const snap = await db.collection('tags').limit(500).get()
  return {
    tags: snap.docs
      .map(doc => ({ name: doc.id, slug: (doc.get('slug') as string | undefined) ?? toSlug(doc.id), count: (doc.get('count') as number | undefined) ?? 0 }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  }
}

export async function listSeries(db: Firestore) {
  const snap = await db.collection('series').limit(500).get()
  return {
    series: snap.docs
      .map(doc => ({ slug: doc.id, name: (doc.get('name') as string | undefined) ?? doc.id, description: (doc.get('description') as string | undefined) ?? '' }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }
}

export function listWidgets(context: IMcpToolContext) {
  return {
    widgets: Object.values(context.widgets).map((descriptor) => {
      const defaults = Object.fromEntries(Object.entries(descriptor.props).map(([key, schema]) => [key, schema.default]))
      return {
        key: descriptor.key,
        name: descriptor.name,
        description: descriptor.description,
        props: descriptor.props,
        /** Paste into the body as is, then change the props. */
        example: `<div data-blog-widget="${descriptor.key}" data-props='${JSON.stringify(defaults).replace(/'/g, '&#39;')}'></div>`
      }
    })
  }
}

// ---------- write tools ----------

export interface ICreateDraftInput {
  title?: unknown
  slug?: unknown
  shortText?: unknown
  body?: unknown
  tags?: unknown
  seriesSlug?: unknown
  seriesOrder?: unknown
  seoTitle?: unknown
  seoDescription?: unknown
  color?: unknown
  /** A media library URL from `list_media`; needs `coverAlt`. */
  coverUrl?: unknown
  coverAlt?: unknown
  /** A media library URL used when the post is shared; the cover is used without one. */
  ogImageUrl?: unknown
}

export async function createDraft(db: Firestore, caller: IMcpCaller, input: ICreateDraftInput, context: IMcpToolContext) {
  const title = requiredText(input.title, 'title', MCP_LIMITS.title)
  const slug = readSlug(input.slug === undefined || input.slug === null || input.slug === '' ? toSlug(title) : input.slug)
  const shortText = optionalText(input.shortText, 'shortText', MCP_LIMITS.shortText)
  const seoTitle = optionalText(input.seoTitle, 'seoTitle', SEO_TITLE_MAX)
  const seoDescription = optionalText(input.seoDescription, 'seoDescription', SEO_DESCRIPTION_MAX)
  const color = readColor(input.color) ?? context.defaultColor
  const { contents, warnings } = prepareAgentBody(input.body, context)
  const tags = (await readTags(db, input.tags)) ?? []
  const series = await readSeries(db, input.seriesSlug, input.seriesOrder)
  const cover = await readCover(input, context)
  if (cover.alt && !cover.fields)
    throw new McpToolError('coverAlt needs a coverUrl.')
  const ogImageUrl = optionalText(input.ogImageUrl, 'ogImageUrl', MCP_LIMITS.url)
  const ogImage = ogImageUrl ? await resolveAgentImage(context, ogImageUrl, 'ogImageUrl') : null

  // Byline from the caller's author profile when there is one, else their staff name
  const author = (await db.collection('authors').doc(caller.uid).get()).data()
  const authorName = (typeof author?.name === 'string' && author.name.trim()) || caller.actor.name

  const ref = db.collection('posts').doc(slug)
  const draftRef = db.collection('postDrafts').doc(slug)
  const contentRef = db.collection('postContents').doc(slug)

  const now = await db.runTransaction(async (tx) => {
    const [postSnap, draftSnap, contentSnap] = await Promise.all([tx.get(ref), tx.get(draftRef), tx.get(contentRef)])
    if (postSnap.exists || draftSnap.exists || contentSnap.exists)
      throw new McpToolError(`A post with the slug "${slug}" already exists. Slugs never change and nothing is overwritten: pick another slug, or use update_draft if it is your draft.`)

    const at = Timestamp.now()
    tx.create(ref, {
      title,
      ...(shortText ? { shortText } : {}),
      color,
      tags,
      ...series,
      ...(seoTitle ? { seoTitle } : {}),
      ...(seoDescription ? { seoDescription } : {}),
      ...cover.fields,
      ...(ogImage ? { ogImageURL: ogImage.url } : {}),
      authorUuid: caller.uid,
      authorName,
      ...(typeof author?.photoURL === 'string' && author.photoURL ? { authorPhotoURL: author.photoURL } : {}),
      ...(typeof author?.slug === 'string' && author.slug ? { authorSlug: author.slug } : {}),
      isPublished: false,
      status: 'draft',
      createdAt: at,
      updatedAt: at
    })
    tx.create(draftRef, { contents, updatedAt: at })
    addPostEvent(tx, ref, { type: 'created', to: 'draft', note: 'Created by an AI agent over MCP', actor: caller.actor }, at)
    return at
  })

  return {
    slug,
    status: 'draft' as const,
    isPublished: false,
    adminUrl: `${context.adminUrl}/posts/${slug}`,
    revision: now.toMillis(),
    warnings
  }
}

export interface IUpdateDraftInput extends ICreateDraftInput {
  ifUpdatedAt?: unknown
}

export async function updateDraft(db: Firestore, caller: IMcpCaller, input: IUpdateDraftInput, context: IMcpToolContext) {
  const slug = readSlug(input.slug)
  if (typeof input.ifUpdatedAt !== 'number' || !Number.isFinite(input.ifUpdatedAt))
    throw new McpToolError('ifUpdatedAt is required: the "revision" number from get_post, so edits made in the meantime are never overwritten.')

  const patch: Record<string, unknown> = {}
  const clearable = (key: string, value: string | undefined) => {
    if (value !== undefined)
      patch[key] = value || FieldValue.delete()
  }
  if (input.title !== undefined)
    patch.title = requiredText(input.title, 'title', MCP_LIMITS.title)
  clearable('shortText', optionalText(input.shortText, 'shortText', MCP_LIMITS.shortText))
  clearable('seoTitle', optionalText(input.seoTitle, 'seoTitle', SEO_TITLE_MAX))
  clearable('seoDescription', optionalText(input.seoDescription, 'seoDescription', SEO_DESCRIPTION_MAX))
  const color = readColor(input.color)
  if (color)
    patch.color = color
  const tags = await readTags(db, input.tags)
  if (tags)
    patch.tags = tags
  if (input.seriesSlug !== undefined) {
    const series = await readSeries(db, input.seriesSlug, input.seriesOrder)
    patch.seriesSlug = series.seriesSlug ?? FieldValue.delete()
    patch.seriesOrder = series.seriesOrder ?? FieldValue.delete()
  } else if (input.seriesOrder !== undefined) {
    throw new McpToolError('seriesOrder needs a seriesSlug.')
  }
  const cover = await readCover(input, context)
  let altOnly = false
  if (cover.fields) {
    Object.assign(patch, cover.fields)
  } else if (cover.url === '') {
    if (cover.alt)
      throw new McpToolError('coverAlt cannot be set while removing the cover (coverUrl "").')
    Object.assign(patch, { imageURL: FieldValue.delete(), imagePath: FieldValue.delete(), imageAlt: FieldValue.delete() })
  } else if (cover.alt !== undefined) {
    if (!cover.alt)
      throw new McpToolError('coverAlt cannot be empty while the post has a cover; to remove the cover send coverUrl "".')
    // Only for a post that has a cover, checked in the transaction
    patch.imageAlt = cover.alt
    altOnly = true
  }
  const ogImageUrl = optionalText(input.ogImageUrl, 'ogImageUrl', MCP_LIMITS.url)
  if (ogImageUrl !== undefined)
    patch.ogImageURL = ogImageUrl ? (await resolveAgentImage(context, ogImageUrl, 'ogImageUrl')).url : FieldValue.delete()
  const body = input.body === undefined ? null : prepareAgentBody(input.body, context)

  if (!Object.keys(patch).length && !body)
    throw new McpToolError('Nothing to update: send at least one of title, shortText, body, tags, seriesSlug, seoTitle, seoDescription, color, coverUrl, coverAlt, ogImageUrl.')

  const ref = db.collection('posts').doc(slug)
  const draftRef = db.collection('postDrafts').doc(slug)

  const result = await db.runTransaction(async (tx) => {
    const [postSnap, draftSnap] = await Promise.all([tx.get(ref), tx.get(draftRef)])
    if (!postSnap.exists)
      throw new McpToolError(`No post with the slug "${slug}".`)
    const post = postSnap.data() as IPost
    assertAgentCanEdit(post, caller, 'update this post')
    if (altOnly && !post.imageURL)
      throw new McpToolError('coverAlt needs a cover: this post has none yet, so send coverUrl with it.')

    const revision = revisionOf(post, draftSnap.exists ? draftSnap.data() : undefined)
    if (revision !== input.ifUpdatedAt)
      throw new McpToolError(`The post changed since you read it (it is now at revision ${revision}). Call get_post again, redo your changes on that version and retry.`)

    const at = Timestamp.now()
    tx.update(ref, { ...patch, updatedAt: at })
    if (body)
      tx.set(draftRef, { contents: body.contents, updatedAt: at }, { merge: true })
    return { at, status: resolvePostStatus(post) }
  })

  return {
    slug,
    status: result.status,
    isPublished: false,
    adminUrl: `${context.adminUrl}/posts/${slug}`,
    revision: result.at.toMillis(),
    warnings: body?.warnings ?? []
  }
}

export async function submitForReview(db: Firestore, caller: IMcpCaller, input: { slug?: unknown, note?: unknown }) {
  const slug = readSlug(input.slug)
  const note = optionalText(input.note, 'note', REVIEW_NOTE_MAX) || undefined
  const response = await submitPostForReview(db, slug, caller.actor, note, post => assertAgentCanEdit(post, caller, 'submit this post'))
  return { slug, status: response.status, isPublished: response.isPublished }
}
