import type { H3Event } from 'h3'
import type { IMcpMedia } from '#admin/server/mcp/tools'
import type { IMediaFile, MediaUsageMap } from '#admin/shared/models/media'
import { randomUUID } from 'node:crypto'
import { getApp } from 'firebase-admin/app'
import { getStorage } from 'firebase-admin/storage'
import { McpToolError } from '#admin/server/mcp/tools'
import { listMediaFiles, scanMediaUsage } from '#admin/server/utils/mediaLibrary'
import { resolveStorageBucket } from '#admin/server/utils/storageBucket'
import { buildDownloadUrl } from '#admin/shared/utils/media'

const CACHE_MS = 60 * 1000

interface ICached<T> {
  at: number
  value: Promise<T>
}

// Per bucket and process: an agent pages through list_media and checks a cover in a few calls,
// and the usage scan reads five collections each time
const listings = new Map<string, ICached<IMediaFile[]>>()
const usages = new Map<string, ICached<MediaUsageMap>>()

function cached<T>(cache: Map<string, ICached<T>>, bucket: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(bucket)
  if (hit && Date.now() - hit.at < CACHE_MS)
    return hit.value
  const value = load()
  cache.set(bucket, { at: Date.now(), value })
  // A failed load is not kept, so the next call retries
  value.catch(() => {
    if (cache.get(bucket)?.value === value)
      cache.delete(bucket)
  })
  return value
}

/** The media library as the MCP tools see it, or null when no Storage bucket is configured. */
export function mcpMedia(event: H3Event): IMcpMedia | null {
  const bucket = resolveStorageBucket(event)
  if (!bucket)
    return null
  return {
    bucket,
    list: () => cached(listings, bucket, () => listMediaFiles(bucket)),
    usage: () => cached(usages, bucket, () => scanMediaUsage(bucket)),
    async read(path, maxBytes) {
      const storage = getStorage(getApp()).bucket(bucket)
      const [metadata] = await storage.file(path).getMetadata()
      // The listing may be a minute old: check the object as it is now, before downloading it
      if (Number(metadata.size ?? 0) > maxBytes)
        throw new McpToolError(`${path} is larger than ${Math.round(maxBytes / 1024)} KB and cannot be shown.`)
      // Pinned to the generation just checked, so a file replaced in between is not read instead
      const [data] = await storage.file(path, { generation: metadata.generation }).download()
      return { data, contentType: metadata.contentType ?? null }
    },
    async store(path, data, { contentType, metadata }) {
      // The same token metadata the client SDK writes, so the file gets the URL the library builds
      const token = randomUUID()
      await getStorage(getApp()).bucket(bucket).file(path).save(data, {
        resumable: false,
        contentType,
        metadata: { metadata: { ...metadata, firebaseStorageDownloadTokens: token } },
        // Only if nothing is at the path yet: an upload never replaces a file
        preconditionOpts: { ifGenerationMatch: 0 }
      })
      // The next list_media (and the usage of a new cover) must see it
      listings.delete(bucket)
      usages.delete(bucket)
      return { url: buildDownloadUrl(bucket, path, token)! }
    }
  }
}
