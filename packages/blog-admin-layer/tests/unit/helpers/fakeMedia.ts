import type { IMcpMedia } from '#admin/server/mcp/tools'
import type { IMediaFile, MediaUsageMap } from '#admin/shared/models/media'
import { Buffer } from 'node:buffer'
import { McpToolError } from '#admin/server/mcp/tools'
import { buildDownloadUrl, mediaFileName, mediaFolderOf } from '#admin/shared/utils/media'

export const MEDIA_BUCKET = 'demo.appspot.com'

/** The URL `list_media` hands out for a path in the fake bucket. */
export function mediaUrl(path: string, bucket = MEDIA_BUCKET): string {
  return buildDownloadUrl(bucket, path, 'tok-1')!
}

export function mediaFile(path: string, overrides: Partial<IMediaFile> = {}): IMediaFile {
  return {
    path,
    folder: mediaFolderOf(path)!,
    name: mediaFileName(path),
    size: 20_000,
    contentType: 'image/webp',
    updated: 1_750_000_000_000,
    url: mediaUrl(path),
    ...overrides
  }
}

/** An in-memory media library; `reads` records what `read` was asked for. */
export function createFakeMedia(files: IMediaFile[], usage: MediaUsageMap = {}) {
  const reads: string[] = []
  const media: IMcpMedia = {
    bucket: MEDIA_BUCKET,
    list: async () => files,
    usage: async () => usage,
    read: async (path, maxBytes) => {
      reads.push(path)
      const file = files.find(candidate => candidate.path === path)
      if (!file)
        throw new Error(`No such object: ${path}`)
      if (file.size > maxBytes)
        throw new McpToolError(`${path} is too large.`)
      return { data: Buffer.from(`bytes of ${path}`), contentType: file.contentType }
    }
  }
  return { media, reads }
}
