import type { IProcessedImage } from '#admin/server/mcp/images'
import type { IMcpCaller, IMcpToolContext, IMcpUploads } from '#admin/server/mcp/tools'
import type { IUploadImageInput } from '#admin/server/mcp/uploads'
import { Buffer } from 'node:buffer'
import { Timestamp } from 'firebase-admin/firestore'
import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { processImage } from '#admin/server/mcp/imageProcessor'
import { MCP_LIMITS, McpToolError } from '#admin/server/mcp/tools'
import { fetchImage, readImageData, readImageUrl, uploadImage } from '#admin/server/mcp/uploads'
import { createRateLimiter } from '#admin/server/oauth/rateLimit'
import { createFakeFirestore } from './helpers/fakeFirestore'
import { createFakeMedia, mediaUrl } from './helpers/fakeMedia'

// The shared workflow code throws h3 errors through Nitro's auto-imported `createError`
vi.stubGlobal('createError', (options: { statusCode: number, statusMessage: string }) => Object.assign(new Error(options.statusMessage), options))

const HOST = 'images.example.com'
const caller: IMcpCaller = { uid: 'user-1', grantId: 'grant-1', actor: { uid: 'user-1', name: 'Ana' } }
const at = (ms: number) => Timestamp.fromMillis(ms)
const T_POST = 1_750_000_000_000

let PNG: Buffer
let WEBP_OUT: Buffer
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')

function seed() {
  const draft = (overrides: Record<string, unknown> = {}) => ({ title: 'Draft', isPublished: false, status: 'draft', authorUuid: 'user-1', createdAt: at(T_POST), updatedAt: at(T_POST), ...overrides })
  return createFakeFirestore({
    'posts/my-draft': draft(),
    'postDrafts/my-draft': { contents: '<p>Body</p>', updatedAt: at(T_POST - 1000) },
    'posts/needs-changes': draft({ status: 'changes' }),
    'posts/in-review': draft({ status: 'review' }),
    'posts/live-post': draft({ isPublished: true, status: 'published' }),
    'posts/live-changes': draft({ isPublished: true, status: 'changes' }),
    'posts/their-draft': draft({ authorUuid: 'user-2' }),
    ...Object.fromEntries(Array.from({ length: 3 }, (_, index) => [`posts/draft-${index}`, draft()]))
  })
}

let fake: ReturnType<typeof seed>
let fakeMedia: ReturnType<typeof createFakeMedia>
let uploads: IMcpUploads & { fetch: ReturnType<typeof vi.fn>, process: ReturnType<typeof vi.fn>, limit: ReturnType<typeof vi.fn> }
let context: IMcpToolContext

function buildUploads(allowedHosts = [HOST]) {
  // The same two caps the endpoint wires up: per connection, then per draft
  const perConnection = createRateLimiter(10, 24 * 60 * 60 * 1000)
  const perDraft = createRateLimiter(5, 24 * 60 * 60 * 1000)
  return {
    allowedHosts,
    limit: vi.fn((slug: string) => !perConnection(caller.grantId) ? 'connection' : !perDraft(slug) ? 'draft' : null),
    fetch: vi.fn(async () => PNG),
    process: vi.fn(async (): Promise<IProcessedImage> => ({ data: WEBP_OUT, contentType: 'image/webp', width: 40, height: 30 }))
  }
}

beforeEach(async () => {
  PNG ??= await sharp({ create: { width: 40, height: 30, channels: 3, background: '#336699' } }).png().toBuffer()
  WEBP_OUT ??= await sharp(PNG).webp().toBuffer()
  fake = seed()
  fakeMedia = createFakeMedia([])
  uploads = buildUploads()
  context = { widgets: {}, media: fakeMedia.media, uploads, blogOrigin: null, defaultColor: '#6366f1', adminUrl: 'https://admin.example.com' }
})

const base64 = (data: Buffer) => data.toString('base64')
const bodyInput = (overrides: IUploadImageInput = {}): IUploadImageInput => ({ slug: 'my-draft', use: 'body', data: base64(PNG), alt: 'A blue color swatch', ...overrides })
const urlInput = (overrides: IUploadImageInput = {}): IUploadImageInput => ({ slug: 'my-draft', use: 'cover', url: `https://${HOST}/photos/Blue%20Wall.jpg?w=2000`, alt: 'A blue painted wall', credit: 'Photo by Ana Ruiz (CC BY 4.0)', ...overrides })

function events(slug: string) {
  return [...fake.store.entries()].filter(([path]) => path.startsWith(`posts/${slug}/events/`)).map(([, event]) => event)
}

async function expectRefusal(promise: Promise<unknown>, pattern: RegExp) {
  const error = await promise.then(() => null, caught => caught)
  expect(error).toBeInstanceOf(McpToolError)
  expect((error as Error).message).toMatch(pattern)
}

/** A refusal that leaves no trace: nothing fetched, processed, stored or written. */
async function expectNothingDone(promise: Promise<unknown>, pattern: RegExp, slug = 'my-draft') {
  const before = JSON.stringify(fake.store.get(`posts/${slug}`))
  await expectRefusal(promise, pattern)
  expect(uploads.fetch).not.toHaveBeenCalled()
  expect(uploads.process).not.toHaveBeenCalled()
  expect(fakeMedia.stored).toEqual([])
  expect(events(slug)).toEqual([])
  expect(JSON.stringify(fake.store.get(`posts/${slug}`))).toBe(before)
}

describe('upload_image: storing', () => {
  it('stores image bytes for the body under posts/{slug}/ and records it', async () => {
    const result = await uploadImage(fake.db, caller, bodyInput(), context)

    expect(uploads.limit).toHaveBeenCalledWith('my-draft')
    expect(uploads.fetch).not.toHaveBeenCalled()
    expect(uploads.process).toHaveBeenCalledWith(PNG)
    expect(fakeMedia.stored).toHaveLength(1)
    const [object] = fakeMedia.stored
    expect(object!.path).toMatch(/^posts\/my-draft\/a-blue-color-swatch-\d+\.webp$/)
    expect(object!.data).toBe(WEBP_OUT)
    expect(object!.contentType).toBe('image/webp')
    expect(object!.metadata).toEqual({ uploadedBy: 'user-1', grantId: 'grant-1', via: 'mcp' })

    expect(result).toMatchObject({ slug: 'my-draft', use: 'body', url: mediaUrl(object!.path), path: object!.path, contentType: 'image/webp', sizeBytes: WEBP_OUT.length, width: 40, height: 30 })
    expect(result).not.toHaveProperty('revision')
    // The post itself is unchanged: the agent places the URL with update_draft
    const post = fake.store.get('posts/my-draft')!
    expect(post.imageURL).toBeUndefined()
    expect(post.updatedAt.toMillis()).toBe(T_POST)

    const [event] = events('my-draft')
    expect(event).toMatchObject({ type: 'image_added', actor: { uid: 'user-1', name: 'Ana' } })
    expect(event.note).toContain('Body image')
    expect(event.note).toContain(object!.path)
    expect(event.note).toContain('image bytes sent by the agent')
  })

  it('imports a URL as the cover: sets imageURL, imagePath and imageAlt, and keeps the source and credit', async () => {
    const result = await uploadImage(fake.db, caller, urlInput(), context)

    expect(uploads.fetch).toHaveBeenCalledTimes(1)
    const [url, maxBytes] = uploads.fetch.mock.calls[0]!
    expect((url as URL).href).toBe(`https://${HOST}/photos/Blue%20Wall.jpg?w=2000`)
    expect(maxBytes).toBe(MCP_LIMITS.uploadBytes)

    const [object] = fakeMedia.stored
    expect(object!.path).toMatch(/^covers\/my-draft\/blue-wall-\d+\.webp$/)
    expect(object!.metadata).toEqual({
      uploadedBy: 'user-1',
      grantId: 'grant-1',
      via: 'mcp',
      sourceUrl: `https://${HOST}/photos/Blue%20Wall.jpg?w=2000`,
      credit: 'Photo by Ana Ruiz (CC BY 4.0)'
    })

    const post = fake.store.get('posts/my-draft')!
    expect(post).toMatchObject({ imageURL: result.url, imagePath: object!.path, imageAlt: 'A blue painted wall', isPublished: false, status: 'draft' })
    // The new revision is what update_draft needs next
    expect(result).toMatchObject({ use: 'cover', coverSet: true, revision: post.updatedAt.toMillis() })
    expect(post.updatedAt.toMillis()).toBeGreaterThan(T_POST)

    const [event] = events('my-draft')
    expect(event.type).toBe('image_added')
    expect(event.note).toContain('Cover image')
    expect(event.note).toContain(`Source: ${HOST}`)
    expect(event.note).toContain('Credit: Photo by Ana Ruiz (CC BY 4.0)')
  })

  it('works on a draft with changes requested, and keeps a credit sent with data', async () => {
    await uploadImage(fake.db, caller, bodyInput({ slug: 'needs-changes', use: 'cover', credit: 'Made by the author' }), context)
    expect(fakeMedia.stored[0]!.path).toMatch(/^covers\/needs-changes\//)
    expect(fakeMedia.stored[0]!.metadata.credit).toBe('Made by the author')
    expect(fakeMedia.stored[0]!.metadata).not.toHaveProperty('sourceUrl')
    expect(fake.store.get('posts/needs-changes')!.imageAlt).toBe('A blue color swatch')
  })

  it('accepts data with a data: URL prefix and ignores its declared type', async () => {
    await uploadImage(fake.db, caller, bodyInput({ data: `data:image/gif;base64,${base64(PNG)}` }), context)
    expect(uploads.process).toHaveBeenCalledWith(PNG)
  })

  it('runs the real processor end to end: a large PNG is stored as WebP of at most 1920 px', async () => {
    const large = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#aa3366' } }).png().toBuffer()
    const result = await uploadImage(fake.db, caller, bodyInput({ data: base64(large) }), { ...context, uploads: { ...uploads, process: data => processImage(data) } })
    expect({ width: result.width, height: result.height }).toEqual({ width: 1920, height: 960 })
    const metadata = await sharp(fakeMedia.stored[0]!.data).metadata()
    expect(metadata).toMatchObject({ format: 'webp', width: 1920, height: 960 })
    expect(metadata.exif).toBeUndefined()
  })
})

describe('upload_image: the draft gate', () => {
  it('refuses a missing post, a live post, a post in review, a live post with changes and another author\'s draft', async () => {
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ slug: 'no-such-post' }), context), /No post with the slug/, 'no-such-post')
    await expectNothingDone(uploadImage(fake.db, caller, urlInput({ slug: 'live-post' }), context), /this post is live/, 'live-post')
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ slug: 'live-changes' }), context), /this post is live/, 'live-changes')
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ slug: 'in-review' }), context), /the post is review/, 'in-review')
    await expectNothingDone(uploadImage(fake.db, caller, urlInput({ slug: 'their-draft' }), context), /belongs to another author/, 'their-draft')
    // None of these counted against the caps
    expect(uploads.limit).not.toHaveBeenCalled()
  })

  it('checks the gate again before writing: a draft sent to review meanwhile gets no cover and no event', async () => {
    const process = vi.fn(async (): Promise<IProcessedImage> => {
      fake.store.set('posts/my-draft', { ...fake.store.get('posts/my-draft'), status: 'review' })
      return { data: WEBP_OUT, contentType: 'image/webp', width: 40, height: 30 }
    })
    await expectRefusal(uploadImage(fake.db, caller, urlInput(), { ...context, uploads: { ...uploads, process } }), /the post is review/)
    expect(fake.store.get('posts/my-draft')!.imageURL).toBeUndefined()
    expect(events('my-draft')).toEqual([])
  })
})

describe('upload_image: input', () => {
  it('needs uploads enabled and a media library', async () => {
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput(), { ...context, uploads: null }), /not enabled/)
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput(), { ...context, media: null }), /not enabled/)
  })

  it('takes exactly one of url or data', async () => {
    await expectNothingDone(uploadImage(fake.db, caller, urlInput({ data: base64(PNG) }), context), /exactly one of url \(an HTTPS URL to import\) or data/)
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ data: undefined }), context), /exactly one of url \(an HTTPS URL to import\) or data/)
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ data: '' }), context), /exactly one of url \(an HTTPS URL to import\) or data/)
  })

  it('needs a valid slug and use', async () => {
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ slug: 'My Draft' }), context), /slug must be/)
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ use: 'logo' }), context), /use must be "cover"/)
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ use: undefined }), context), /use must be "cover"/)
  })

  it('requires alt text of at most 160 characters', async () => {
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ alt: undefined }), context), /alt is required/)
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ alt: '   ' }), context), /alt is required/)
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ alt: 'a'.repeat(161) }), context), /alt must be 160 characters or fewer/)
  })

  it('requires a credit of at most 300 characters with url', async () => {
    await expectNothingDone(uploadImage(fake.db, caller, urlInput({ credit: undefined }), context), /credit is required/)
    await expectNothingDone(uploadImage(fake.db, caller, urlInput({ credit: '' }), context), /credit is required/)
    await expectNothingDone(uploadImage(fake.db, caller, urlInput({ credit: 'c'.repeat(301) }), context), /credit must be 300 characters or fewer/)
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ credit: 'c'.repeat(301) }), context), /credit must be 300 characters or fewer/)
  })

  it('refuses data that is not base64 or not a JPEG, PNG or WebP image', async () => {
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ data: 'not base64!' }), context), /not valid base64/)
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ data: 12 }), context), /base64 string/)
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ data: base64(SVG) }), context), /not a JPEG, PNG or WebP/)
    // A declared PNG type does not make an SVG one
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ data: `data:image/png;base64,${base64(SVG)}` }), context), /not a JPEG, PNG or WebP/)
    const gif = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } }).gif().toBuffer()
    await expectNothingDone(uploadImage(fake.db, caller, bodyInput({ data: base64(gif) }), context), /not a JPEG, PNG or WebP/)
  })

  it('refuses a fetched file that is not an image without processing or storing it', async () => {
    uploads.fetch.mockResolvedValueOnce(Buffer.from('<!doctype html><html></html>'))
    await expectRefusal(uploadImage(fake.db, caller, urlInput(), context), /not a JPEG, PNG or WebP/)
    expect(uploads.process).not.toHaveBeenCalled()
    expect(fakeMedia.stored).toEqual([])
    expect(events('my-draft')).toEqual([])
  })

  it('stores nothing when processing refuses the image', async () => {
    uploads.process.mockRejectedValueOnce(new McpToolError('The image is too large: at most 40,000,000 pixels.'))
    await expectRefusal(uploadImage(fake.db, caller, bodyInput(), context), /too large/)
    expect(fakeMedia.stored).toEqual([])
    expect(events('my-draft')).toEqual([])
  })
})

describe('upload_image: URL import', () => {
  it('is off with an empty allowlist', async () => {
    context.uploads = buildUploads([])
    uploads = context.uploads as typeof uploads
    await expectNothingDone(uploadImage(fake.db, caller, urlInput(), context), /Importing images by URL is not enabled/)
    // Bytes still work
    await uploadImage(fake.db, caller, bodyInput(), context)
    expect(fakeMedia.stored).toHaveLength(1)
  })

  it('refuses hosts off the allowlist, plain HTTP, IP addresses, credentials and other ports', async () => {
    for (const url of [
      'https://evil.example.com/a.png',
      `https://sub.${HOST}/a.png`,
      `https://${HOST}.evil.com/a.png`,
      `http://${HOST}/a.png`,
      'https://127.0.0.1/a.png',
      'https://[::1]/a.png',
      `https://user:pass@${HOST}/a.png`,
      `https://${HOST}:8443/a.png`,
      `ftp://${HOST}/a.png`,
      'not a url',
      `https://${HOST}/${'a'.repeat(MCP_LIMITS.url)}`
    ])
      await expectNothingDone(uploadImage(fake.db, caller, urlInput({ url }), context), /./)
  })

  it('reads allowed URLs as given, without the fragment', () => {
    expect(readImageUrl(`https://${HOST}/a.png#frag`, [HOST]).href).toBe(`https://${HOST}/a.png`)
    expect(readImageUrl(`https://IMAGES.example.com:443/a.png`, [HOST]).href).toBe(`https://${HOST}/a.png`)
    expect(() => readImageUrl(`https://${HOST}/a.png`, ['other.example.com'])).toThrow(/only be imported from other\.example\.com/)
  })

  it('never fetches a private address, even when it is the URL host', async () => {
    await expectRefusal(fetchImage(new URL('https://127.0.0.1/a.png'), 1000), /private or reserved/)
    await expectRefusal(fetchImage(new URL('https://[::1]/a.png'), 1000), /private or reserved/)
    await expectRefusal(fetchImage(new URL('https://169.254.169.254/latest/meta-data'), 1000), /private or reserved/)
    // `localhost` resolves to a loopback address, refused in the socket's own lookup
    await expectRefusal(fetchImage(new URL('https://localhost/a.png'), 1000), /private or reserved/)
  })
})

describe('upload_image: limits', () => {
  it('allows 5 images per draft per day', async () => {
    for (let index = 0; index < 5; index += 1)
      await uploadImage(fake.db, caller, bodyInput(), context)
    expect(fakeMedia.stored).toHaveLength(5)
    await expectRefusal(uploadImage(fake.db, caller, urlInput(), context), /daily limit of images for this draft/)
    // Checked before any fetch or processing
    expect(uploads.fetch).not.toHaveBeenCalled()
    expect(uploads.process).toHaveBeenCalledTimes(5)
    expect(fakeMedia.stored).toHaveLength(5)
    // Another draft still has room
    await uploadImage(fake.db, caller, bodyInput({ slug: 'draft-0' }), context)
    expect(fakeMedia.stored).toHaveLength(6)
  })

  it('allows 10 images per connection per day', async () => {
    for (const slug of ['my-draft', 'needs-changes', 'draft-0']) {
      for (let index = 0; index < 3; index += 1)
        await uploadImage(fake.db, caller, bodyInput({ slug }), context)
    }
    await uploadImage(fake.db, caller, bodyInput({ slug: 'draft-1' }), context)
    expect(fakeMedia.stored).toHaveLength(10)
    await expectRefusal(uploadImage(fake.db, caller, urlInput({ slug: 'draft-2' }), context), /daily limit of images for this connection/)
    expect(uploads.fetch).not.toHaveBeenCalled()
    expect(fakeMedia.stored).toHaveLength(10)
  })
})

describe('readImageData', () => {
  it('decodes base64 and caps the size', () => {
    expect(readImageData(base64(PNG)).equals(PNG)).toBe(true)
    expect(readImageData(`${base64(PNG).slice(0, 20)}\n${base64(PNG).slice(20)}`).equals(PNG)).toBe(true)
    expect(() => readImageData('abc')).toThrow(/not valid base64/)
    expect(() => readImageData(Buffer.alloc(MCP_LIMITS.uploadBytes + 3).toString('base64'))).toThrow(/larger than 5 MB/)
  })
})
