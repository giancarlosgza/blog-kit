import type { CallToolResult } from '@modelcontextprotocol/server'
import type { Firestore } from 'firebase-admin/firestore'
import type { IMcpAuditEntry, McpContent } from './run'
import type { IMcpCaller, IMcpToolContext, McpToolName } from './tools'
import { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
import { AGENT_MEDIA_FOLDERS } from '#admin/shared/models/media'
import { getMedia, listMedia } from './media'
import { runTool } from './run'
import {
  createDraft,
  getPost,
  listPosts,
  listSeries,
  listTags,
  listWidgets,
  MCP_LIMITS,
  McpToolError,
  submitForReview,
  updateDraft
} from './tools'
import { uploadImage } from './uploads'

export interface IMcpServerDeps {
  db: Firestore
  caller: IMcpCaller
  context: IMcpToolContext
  /** Counts a new draft against the grant's daily cap; `false` once it is used up. */
  allowDraft: () => boolean
  /** Counts a `get_media` call against the grant's hourly cap; `false` once it is used up. */
  allowMedia: () => boolean
  audit: (entry: IMcpAuditEntry) => void
  name: string
  version: string
}

const READ = { readOnlyHint: true, openWorldHint: false } as const
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const
// It may fetch a URL from an allowed host
const UPLOAD = { readOnlyHint: false, destructiveHint: false, openWorldHint: true } as const

const slug = z.string().describe('URL slug of the post: lowercase letters, digits and hyphens')
const draftFields = {
  shortText: z.string().max(MCP_LIMITS.shortText).optional().describe('One or two sentence summary; the meta description unless seoDescription is set'),
  tags: z.array(z.string()).max(MCP_LIMITS.tags).optional().describe('Existing tag names from list_tags (case-sensitive)'),
  seriesSlug: z.string().optional().describe('Slug of an existing series from list_series'),
  seriesOrder: z.number().int().min(1).optional().describe('Part number within the series, from 1'),
  seoTitle: z.string().optional().describe('Search title override, 60 characters or fewer'),
  seoDescription: z.string().optional().describe('Meta description override, 160 characters or fewer'),
  color: z.string().optional().describe('Accent color as hex, e.g. #6366f1'),
  coverUrl: z.string().optional().describe('Cover image: the url of an image from list_media (look at it with get_media first). Needs coverAlt'),
  coverAlt: z.string().max(MCP_LIMITS.imageAlt).optional().describe('Alt text for the cover: what the image shows, in one sentence, for readers who cannot see it. Not the post title or "cover image"'),
  ogImageUrl: z.string().optional().describe('Image for social shares: the url of an image from list_media. Without it the cover is used')
}
const bodyField = z.string().describe('The article as HTML: p, h2, h3, ul, ol, blockquote, pre > code, a, table, img with a src from list_media and real alt text, and widget placeholders from list_widgets. Scripts, styles and images from anywhere else are removed')

/**
 * The MCP server for one request, bound to the authenticated caller. Only drafting tools and media
 * tools are registered: there is no tool for publishing, scheduling, deleting, settings or users.
 * `upload_image` adds a new file for one of the agent's drafts, and only while uploads are on; no
 * tool changes, replaces or deletes a file.
 */
export function buildMcpServer(deps: IMcpServerDeps): McpServer {
  const { db, caller, context } = deps
  const server = new McpServer({ name: deps.name, version: deps.version })
  const run = <T>(tool: McpToolName, task: () => T | Promise<T>, render?: (result: T) => McpContent[]): Promise<CallToolResult> =>
    runTool({ tool, uid: caller.uid, grantId: caller.grantId }, task, deps.audit, render)

  server.registerTool('list_posts', {
    title: 'List posts',
    description: 'List the blog posts (drafts and published) with slug, title, summary, status, tags, series and dates, newest first. Use it to see what exists before writing.',
    inputSchema: z.object({
      status: z.enum(['draft', 'review', 'changes', 'scheduled', 'published']).optional().describe('Only posts in this workflow status'),
      tag: z.string().optional().describe('Only posts with this tag name'),
      limit: z.number().int().min(1).max(MCP_LIMITS.pageSize).optional().describe('Posts per page, default 20'),
      cursor: z.string().optional().describe('nextCursor from the previous page')
    }),
    annotations: READ
  }, input => run('list_posts', () => listPosts(db, input)))

  server.registerTool('get_post', {
    title: 'Get a post',
    description: 'Read one post: metadata and its HTML body (the working draft, or the published body). Use it to study the voice and structure of recent posts, and to get the "revision" that update_draft needs.',
    inputSchema: z.object({
      slug,
      version: z.enum(['draft', 'published']).optional().describe('Which body to return; default is the draft when there is one')
    }),
    annotations: READ
  }, input => run('get_post', () => getPost(db, input)))

  server.registerTool('list_tags', {
    title: 'List tags',
    description: 'List the existing tags with how many posts use each. Drafts can only use these names.',
    inputSchema: z.object({}),
    annotations: READ
  }, () => run('list_tags', () => listTags(db)))

  server.registerTool('list_series', {
    title: 'List series',
    description: 'List the existing post series. Drafts can only join one of these.',
    inputSchema: z.object({}),
    annotations: READ
  }, () => run('list_series', () => listSeries(db)))

  server.registerTool('list_widgets', {
    title: 'List widgets',
    description: 'List the interactive widgets this blog can embed, with their props and an example placeholder to paste into a body.',
    inputSchema: z.object({}),
    annotations: READ
  }, () => run('list_widgets', () => listWidgets(context)))

  server.registerTool('list_media', {
    title: 'List media',
    description: 'List the images already in the blog media library (covers, posts and seo folders), newest first, with their url, size and the posts that use each. These are the only images a draft can use, as coverUrl, ogImageUrl or an img src in the body. File names say little: look at a candidate with get_media before choosing it.',
    inputSchema: z.object({
      folder: z.enum(AGENT_MEDIA_FOLDERS).optional().describe('Only this folder: covers (post covers), posts (images inside bodies) or seo (social share images)'),
      query: z.string().optional().describe('Only files whose name or path contains this text'),
      unusedOnly: z.boolean().optional().describe('Only files no post uses yet'),
      limit: z.number().int().min(1).max(MCP_LIMITS.pageSize).optional().describe('Files per page, default 20'),
      cursor: z.string().optional().describe('nextCursor from the previous page')
    }),
    annotations: READ
  }, input => run('list_media', () => listMedia(context, input)))

  server.registerTool('get_media', {
    title: 'Look at an image',
    description: `Show one image from list_media so you can see what it depicts before using it, and write alt text that describes it. JPEG, PNG, WebP and GIF up to ${MCP_LIMITS.mediaRead / 1024} KB (canView in list_media).`,
    inputSchema: z.object({
      path: z.string().optional().describe('The path from list_media'),
      url: z.string().optional().describe('Or the url from list_media')
    }),
    annotations: READ
  }, input => run('get_media', () => {
    if (!deps.allowMedia())
      throw new McpToolError('The hourly limit of get_media calls for this connection is used up. Choose from list_media without viewing, or try again later.')
    return getMedia(context, input)
  }, ({ file, image }) => [
    { type: 'text', text: JSON.stringify(file, null, 2) },
    { type: 'image', data: image.data, mimeType: image.mimeType }
  ]))

  server.registerTool('create_draft', {
    title: 'Create a draft',
    description: 'Create a new post as a hidden draft for a person to review in the admin. It is never published by this tool. Fails if the slug already exists. For a cover, pick an image from list_media, look at it with get_media, and send its url as coverUrl with real alt text as coverAlt.',
    inputSchema: z.object({
      title: z.string().max(MCP_LIMITS.title).describe('Post title'),
      slug: slug.optional().describe('URL slug; generated from the title when omitted. It cannot be changed later'),
      body: bodyField,
      ...draftFields
    }),
    annotations: WRITE
  }, input => run('create_draft', () => {
    if (!deps.allowDraft())
      throw new McpToolError('The daily limit of new drafts for this connection is used up. Try again tomorrow.')
    return createDraft(db, caller, input, context)
  }))

  server.registerTool('update_draft', {
    title: 'Update a draft',
    description: 'Change a draft you created (status draft or changes requested, not live). Send only the fields to change; body replaces the whole body, and an empty string clears an optional field (coverUrl "" removes the cover and its alt text). Needs the "revision" from get_post as ifUpdatedAt.',
    inputSchema: z.object({
      slug,
      ifUpdatedAt: z.number().describe('The "revision" from get_post; the update fails if the post changed since'),
      title: z.string().max(MCP_LIMITS.title).optional().describe('New title'),
      body: bodyField.optional(),
      ...draftFields
    }),
    annotations: WRITE
  }, input => run('update_draft', () => updateDraft(db, caller, input, context)))

  server.registerTool('submit_for_review', {
    title: 'Submit for review',
    description: 'Send one of your drafts to the review queue so a person can approve and publish it. It stays hidden until they do.',
    inputSchema: z.object({
      slug,
      note: z.string().max(1000).optional().describe('Optional note for the reviewer')
    }),
    annotations: WRITE
  }, input => run('submit_for_review', () => submitForReview(db, caller, input)))

  if (context.uploads) {
    const urlImport = context.uploads.allowedHosts.length
      ? `, or url: an HTTPS link to the image file on ${context.uploads.allowedHosts.join(', ')} (with credit)`
      : ' (importing by URL is not enabled on this blog)'
    server.registerTool('upload_image', {
      title: 'Add an image',
      description: `Add a new image to the media library for one of your drafts (status draft or changes requested, not live), when nothing in list_media fits. use "cover" also sets it as the draft's cover with alt as its alt text; use "body" returns a url to place in the body with update_draft. Send the image as data (base64)${urlImport}. JPEG, PNG or WebP only; it is converted to WebP, at most 1920 px. Only use images you have the right to use, and say whose they are in credit. Limited per connection and per draft each day.`,
      inputSchema: z.object({
        slug,
        use: z.enum(['cover', 'body']).describe('cover: becomes the draft cover. body: for an img in the body'),
        data: z.string().optional().describe('The image file as base64 (JPEG, PNG or WebP). Send this or url'),
        url: z.string().optional().describe('An https:// URL of the image file on an allowed host. Send this or data'),
        alt: z.string().max(MCP_LIMITS.imageAlt).describe('What the image shows, in one sentence, for readers who cannot see it'),
        credit: z.string().max(MCP_LIMITS.shortText).optional().describe('Author or source and licence, e.g. "Photo by Ana Ruiz on Unsplash (Unsplash License)". Required with url')
      }),
      annotations: UPLOAD
    }, input => run('upload_image', () => uploadImage(db, caller, input, context)))
  }

  return server
}
