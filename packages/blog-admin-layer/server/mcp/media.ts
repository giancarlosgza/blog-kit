import type { IMediaFile, MediaUsageMap } from '#admin/shared/models/media'
import type { IMcpMedia, IMcpToolContext } from './tools'
import { AGENT_MEDIA_FOLDERS } from '#admin/shared/models/media'
import { agentMediaPath, agentObjectPath, isAgentMediaFolder } from '#admin/shared/utils/media'
import { agentMediaFiles, MCP_LIMITS, McpToolError } from './tools'

/**
 * The read-only media tools as plain functions over an injected `IMcpMedia`. They list and show
 * files from the agent folders only; nothing here uploads, deletes, renames or moves a file.
 */

/** What `get_media` can return as an image block; the formats every MCP client renders. */
export const VIEWABLE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const

function requireMedia(context: IMcpToolContext): IMcpMedia {
  if (!context.media)
    throw new McpToolError('This blog has no media library configured, so there are no images to use.')
  return context.media
}

function canView(file: IMediaFile): boolean {
  return (VIEWABLE_IMAGE_TYPES as readonly (string | null)[]).includes(file.contentType) && file.size <= MCP_LIMITS.mediaRead
}

function mediaItem(file: IMediaFile & { url: string }, usage: MediaUsageMap) {
  return {
    path: file.path,
    url: file.url,
    folder: file.folder,
    name: file.name,
    sizeBytes: file.size,
    contentType: file.contentType,
    updatedAt: file.updated ? new Date(file.updated).toISOString() : null,
    usedIn: (usage[file.path] ?? []).map(place => ({ kind: place.kind, title: place.title })),
    /** Whether get_media can show it (a common image type within the size cap). */
    canView: canView(file)
  }
}

export async function listMedia(context: IMcpToolContext, input: { folder?: unknown, query?: unknown, unusedOnly?: unknown, limit?: unknown, cursor?: unknown } = {}) {
  const media = requireMedia(context)
  if (input.folder !== undefined && !isAgentMediaFolder(input.folder))
    throw new McpToolError(`folder must be one of ${AGENT_MEDIA_FOLDERS.join(', ')}.`)
  if (input.query !== undefined && typeof input.query !== 'string')
    throw new McpToolError('query must be text to look for in file names.')
  const query = (input.query as string | undefined)?.trim().toLowerCase() ?? ''
  const limit = typeof input.limit === 'number' && Number.isInteger(input.limit) ? Math.min(Math.max(input.limit, 1), MCP_LIMITS.pageSize) : 20
  const offset = typeof input.cursor === 'string' && /^\d+$/.test(input.cursor) ? Number(input.cursor) : 0

  const [files, usage] = await Promise.all([agentMediaFiles(media), media.usage()])
  // The listing is already newest first
  const matches = files.filter(file =>
    (input.folder === undefined || file.folder === input.folder)
    && (!query || file.path.toLowerCase().includes(query))
    && (input.unusedOnly !== true || !usage[file.path]?.length))

  return {
    files: matches.slice(offset, offset + limit).map(file => mediaItem(file, usage)),
    total: matches.length,
    nextCursor: offset + limit < matches.length ? String(offset + limit) : null
  }
}

export async function getMedia(context: IMcpToolContext, input: { path?: unknown, url?: unknown }) {
  const media = requireMedia(context)
  if ((input.path === undefined) === (input.url === undefined))
    throw new McpToolError('Send either path or url of a file from list_media.')
  const path = input.url !== undefined ? agentMediaPath(input.url, media.bucket) : agentObjectPath(input.path)
  if (!path)
    throw new McpToolError(`That is not a file in this blog's media library (covers, posts or seo folders). Call list_media for the files you can use.`)

  const [files, usage] = await Promise.all([agentMediaFiles(media), media.usage()])
  const file = files.find(candidate => candidate.path === path)
  if (!file)
    throw new McpToolError(`There is no file at ${path} in the media library. Call list_media for the files that exist.`)
  if (!(VIEWABLE_IMAGE_TYPES as readonly (string | null)[]).includes(file.contentType))
    throw new McpToolError(`${path} is ${file.contentType ?? 'of an unknown type'}; get_media shows only JPEG, PNG, WebP and GIF images. You can still use its url if it is an image.`)
  if (file.size > MCP_LIMITS.mediaRead)
    throw new McpToolError(`${path} is ${Math.ceil(file.size / 1024)} KB; get_media shows images up to ${MCP_LIMITS.mediaRead / 1024} KB. Judge it by its name and where it is used, or pick another.`)

  const { data, contentType } = await media.read(path, MCP_LIMITS.mediaRead)
  const mimeType = contentType ?? file.contentType!
  if (!(VIEWABLE_IMAGE_TYPES as readonly string[]).includes(mimeType))
    throw new McpToolError(`${path} changed and is no longer a JPEG, PNG, WebP or GIF image. Call list_media again.`)
  return { file: mediaItem(file, usage), image: { data: data.toString('base64'), mimeType } }
}
