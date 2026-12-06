import type { CallToolResult } from '@modelcontextprotocol/server'
import type { Firestore } from 'firebase-admin/firestore'
import type { IMcpAuditEntry } from './run'
import type { IMcpCaller, IMcpToolContext, McpToolName } from './tools'
import { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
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

export interface IMcpServerDeps {
  db: Firestore
  caller: IMcpCaller
  context: IMcpToolContext
  /** Counts a new draft against the grant's daily cap; `false` once it is used up. */
  allowDraft: () => boolean
  audit: (entry: IMcpAuditEntry) => void
  name: string
  version: string
}

const READ = { readOnlyHint: true, openWorldHint: false } as const
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const

const slug = z.string().describe('URL slug of the post: lowercase letters, digits and hyphens')
const draftFields = {
  shortText: z.string().max(MCP_LIMITS.shortText).optional().describe('One or two sentence summary; the meta description unless seoDescription is set'),
  tags: z.array(z.string()).max(MCP_LIMITS.tags).optional().describe('Existing tag names from list_tags (case-sensitive)'),
  seriesSlug: z.string().optional().describe('Slug of an existing series from list_series'),
  seriesOrder: z.number().int().min(1).optional().describe('Part number within the series, from 1'),
  seoTitle: z.string().optional().describe('Search title override, 60 characters or fewer'),
  seoDescription: z.string().optional().describe('Meta description override, 160 characters or fewer'),
  color: z.string().optional().describe('Accent color as hex, e.g. #6366f1')
}
const bodyField = z.string().describe('The article as HTML: p, h2, h3, ul, ol, blockquote, pre > code, a, table, and widget placeholders from list_widgets. Scripts, styles and images from other sites are removed')

/**
 * The MCP server for one request, bound to the authenticated caller. Only drafting tools are
 * registered: there is no tool for publishing, scheduling, deleting, settings, users or media.
 */
export function buildMcpServer(deps: IMcpServerDeps): McpServer {
  const { db, caller, context } = deps
  const server = new McpServer({ name: deps.name, version: deps.version })
  const run = (tool: McpToolName, task: () => unknown): Promise<CallToolResult> => runTool({ tool, uid: caller.uid, grantId: caller.grantId }, task, deps.audit)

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

  server.registerTool('create_draft', {
    title: 'Create a draft',
    description: 'Create a new post as a hidden draft for a person to review in the admin. It is never published by this tool. Fails if the slug already exists.',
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
    description: 'Change a draft you created (status draft or changes requested, not live). Send only the fields to change; body replaces the whole body. Needs the "revision" from get_post as ifUpdatedAt.',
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

  return server
}
