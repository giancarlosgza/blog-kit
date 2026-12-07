import type { IMcpAuditEntry } from '#admin/server/mcp/run'
import type { IMcpToolContext } from '#admin/server/mcp/tools'
import { Buffer } from 'node:buffer'
import { describe, expect, it, vi } from 'vitest'
import { getMedia, listMedia } from '#admin/server/mcp/media'
import { runTool } from '#admin/server/mcp/run'
import { MCP_LIMITS, McpToolError } from '#admin/server/mcp/tools'
import { createFakeMedia, mediaFile, mediaUrl } from './helpers/fakeMedia'

const files = [
  mediaFile('covers/color-theory/cover.webp', { updated: 1_750_000_300_000 }),
  mediaFile('posts/color-theory/wheel.png', { contentType: 'image/png', updated: 1_750_000_200_000 }),
  mediaFile('seo/color-theory/og.jpg', { contentType: 'image/jpeg', updated: 1_750_000_100_000 }),
  mediaFile('covers/old/Banner-Sunset.webp', { updated: 1_740_000_000_000 }),
  mediaFile('covers/big/huge.png', { contentType: 'image/png', size: MCP_LIMITS.mediaRead + 1, updated: 1_730_000_000_000 }),
  mediaFile('posts/misc/diagram.svg', { contentType: 'image/svg+xml', updated: 1_720_000_000_000 }),
  mediaFile('posts/misc/no-token.png', { url: null, updated: 1_710_000_000_000 }),
  mediaFile('authors/user-1/me.webp', { updated: 1_760_000_000_000 }),
  mediaFile('logos/logo.svg', { contentType: 'image/svg+xml', updated: 1_760_000_000_000 })
]

const usage = {
  'covers/color-theory/cover.webp': [{ kind: 'post-cover' as const, id: 'color-theory', title: 'Color Theory', editPath: '/posts/color-theory' }],
  'posts/color-theory/wheel.png': [
    { kind: 'post-body' as const, id: 'color-theory', title: 'Color Theory', editPath: '/posts/color-theory' },
    { kind: 'post-body' as const, id: 'palettes', title: 'Palettes', editPath: '/posts/palettes' }
  ],
  'authors/user-1/me.webp': [{ kind: 'author-photo' as const, id: 'user-1', title: 'Ana', editPath: '/authors/user-1/edit' }]
}

function contextWith(media = createFakeMedia(files, usage).media): IMcpToolContext {
  return { widgets: {}, media, uploads: null, blogOrigin: 'https://blog.example.com', defaultColor: '#6366f1', adminUrl: 'https://admin.example.com' }
}

async function expectRefusal(promise: Promise<unknown>, pattern: RegExp) {
  const error = await promise.then(() => null, caught => caught)
  expect(error).toBeInstanceOf(McpToolError)
  expect((error as Error).message).toMatch(pattern)
}

describe('list_media', () => {
  it('lists only the agent folders and only files with a download URL, newest first', async () => {
    const result = await listMedia(contextWith())
    expect(result.files.map(file => file.path)).toEqual([
      'covers/color-theory/cover.webp',
      'posts/color-theory/wheel.png',
      'seo/color-theory/og.jpg',
      'covers/old/Banner-Sunset.webp',
      'covers/big/huge.png',
      'posts/misc/diagram.svg'
    ])
    expect(result.total).toBe(6)
    expect(result.nextCursor).toBeNull()
  })

  it('describes each file with where it is used and whether get_media can show it', async () => {
    const { files: listed } = await listMedia(contextWith())
    expect(listed[1]).toEqual({
      path: 'posts/color-theory/wheel.png',
      url: mediaUrl('posts/color-theory/wheel.png'),
      folder: 'posts',
      name: 'wheel.png',
      sizeBytes: 20_000,
      contentType: 'image/png',
      updatedAt: new Date(1_750_000_200_000).toISOString(),
      usedIn: [{ kind: 'post-body', title: 'Color Theory' }, { kind: 'post-body', title: 'Palettes' }],
      canView: true
    })
    expect(listed.find(file => file.name === 'huge.png')?.canView).toBe(false)
    expect(listed.find(file => file.name === 'diagram.svg')?.canView).toBe(false)
  })

  it('filters by folder, name and usage', async () => {
    const paths = async (input: Parameters<typeof listMedia>[1]) => (await listMedia(contextWith(), input)).files.map(file => file.path)
    expect(await paths({ folder: 'seo' })).toEqual(['seo/color-theory/og.jpg'])
    expect(await paths({ query: 'banner' })).toEqual(['covers/old/Banner-Sunset.webp'])
    expect(await paths({ query: ' COLOR-THEORY ', folder: 'covers' })).toEqual(['covers/color-theory/cover.webp'])
    expect(await paths({ unusedOnly: true })).toEqual(['seo/color-theory/og.jpg', 'covers/old/Banner-Sunset.webp', 'covers/big/huge.png', 'posts/misc/diagram.svg'])
  })

  it('pages with an offset cursor and caps the page size', async () => {
    const first = await listMedia(contextWith(), { limit: 4 })
    expect(first.files).toHaveLength(4)
    expect(first.nextCursor).toBe('4')
    const second = await listMedia(contextWith(), { limit: 4, cursor: first.nextCursor })
    expect(second.files.map(file => file.name)).toEqual(['huge.png', 'diagram.svg'])
    expect(second.nextCursor).toBeNull()

    const many = Array.from({ length: 70 }, (_, index) => mediaFile(`covers/p/${index}.webp`))
    const capped = await listMedia(contextWith(createFakeMedia(many).media), { limit: 999 })
    expect(capped.files).toHaveLength(MCP_LIMITS.pageSize)
    expect(capped.nextCursor).toBe(String(MCP_LIMITS.pageSize))
  })

  it('refuses folders outside the agent folders and a missing library', async () => {
    await expectRefusal(listMedia(contextWith(), { folder: 'authors' }), /folder must be one of covers, posts, seo/)
    await expectRefusal(listMedia(contextWith(), { folder: 'logos' }), /folder must be/)
    await expectRefusal(listMedia(contextWith(), { query: 3 }), /query must be/)
    await expectRefusal(listMedia({ ...contextWith(), media: null }), /no media library/)
  })
})

describe('get_media', () => {
  it('returns the metadata and the bytes, by path or by url', async () => {
    const { media, reads } = createFakeMedia(files, usage)
    const byPath = await getMedia(contextWith(media), { path: 'seo/color-theory/og.jpg' })
    expect(byPath.file).toMatchObject({ path: 'seo/color-theory/og.jpg', contentType: 'image/jpeg', usedIn: [], canView: true })
    expect(byPath.image).toEqual({ data: Buffer.from('bytes of seo/color-theory/og.jpg').toString('base64'), mimeType: 'image/jpeg' })

    const byUrl = await getMedia(contextWith(media), { url: mediaUrl('covers/color-theory/cover.webp') })
    expect(byUrl.file.usedIn).toEqual([{ kind: 'post-cover', title: 'Color Theory' }])
    expect(reads).toEqual(['seo/color-theory/og.jpg', 'covers/color-theory/cover.webp'])
  })

  it('refuses other types and large files without downloading them', async () => {
    const { media, reads } = createFakeMedia(files, usage)
    await expectRefusal(getMedia(contextWith(media), { path: 'posts/misc/diagram.svg' }), /image\/svg\+xml; get_media shows only JPEG, PNG, WebP and GIF/)
    await expectRefusal(getMedia(contextWith(media), { path: 'covers/big/huge.png' }), /up to 1024 KB/)
    expect(reads).toEqual([])
  })

  it('refuses unknown paths and anything outside the agent folders', async () => {
    const { media, reads } = createFakeMedia(files, usage)
    const context = contextWith(media)
    await expectRefusal(getMedia(context, { path: 'covers/nope.webp' }), /no file at covers\/nope.webp/)
    // Exists, but has no download URL to store
    await expectRefusal(getMedia(context, { path: 'posts/misc/no-token.png' }), /no file at/)
    await expectRefusal(getMedia(context, { path: 'authors/user-1/me.webp' }), /not a file in this blog's media library/)
    await expectRefusal(getMedia(context, { path: 'logos/logo.svg' }), /not a file/)
    await expectRefusal(getMedia(context, { path: 'covers/../authors/user-1/me.webp' }), /not a file/)
    await expectRefusal(getMedia(context, { url: mediaUrl('authors/user-1/me.webp') }), /not a file/)
    await expectRefusal(getMedia(context, { url: mediaUrl('covers/color-theory/cover.webp', 'other.appspot.com') }), /not a file/)
    await expectRefusal(getMedia(context, { url: 'covers/color-theory/cover.webp' }), /not a file/)
    await expectRefusal(getMedia(context, {}), /either path or url/)
    await expectRefusal(getMedia(context, { path: 'covers/color-theory/cover.webp', url: mediaUrl('covers/color-theory/cover.webp') }), /either path or url/)
    expect(reads).toEqual([])
  })

  it('passes on the read refusal when the object grew since it was listed', async () => {
    const { media } = createFakeMedia(files, usage)
    const stale = {
      ...media,
      read: async () => {
        throw new McpToolError('covers/color-theory/cover.webp is larger than 1024 KB and cannot be shown.')
      }
    }
    await expectRefusal(getMedia(contextWith(stale), { path: 'covers/color-theory/cover.webp' }), /larger than/)
  })
})

describe('runTool with an image block', () => {
  const entry = { tool: 'get_media', uid: 'user-1', grantId: 'grant-1' }

  it('returns the rendered blocks and keeps the bytes out of the audit line', async () => {
    const audit = vi.fn<(entry: IMcpAuditEntry) => void>()
    const result = await runTool(entry, () => getMedia(contextWith(), { path: 'seo/color-theory/og.jpg' }), audit, ({ file, image }) => [
      { type: 'text', text: JSON.stringify(file) },
      { type: 'image', data: image.data, mimeType: image.mimeType }
    ])
    expect(result.isError).toBeUndefined()
    expect(result.content).toHaveLength(2)
    expect(result.content[1]).toEqual({ type: 'image', data: Buffer.from('bytes of seo/color-theory/og.jpg').toString('base64'), mimeType: 'image/jpeg' })
    expect(result.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('"path":"seo/color-theory/og.jpg"') })
    expect(audit).toHaveBeenCalledWith({ ...entry, ok: true })
    expect(JSON.stringify(audit.mock.calls)).not.toContain(Buffer.from('bytes of').toString('base64').slice(0, 8))
  })

  it('reports a refusal as text, without calling render', async () => {
    const audit = vi.fn<(entry: IMcpAuditEntry) => void>()
    const render = vi.fn(() => [])
    const result = await runTool(entry, () => getMedia(contextWith(), { path: 'covers/big/huge.png' }), audit, render)
    expect(result.isError).toBe(true)
    expect(result.content).toEqual([{ type: 'text', text: expect.stringMatching(/up to 1024 KB/) }])
    expect(render).not.toHaveBeenCalled()
  })
})
