import type { WidgetDescriptor } from '@giancarlosgza/blog-core'
import type { IMcpAuditEntry } from '#admin/server/mcp/run'
import type { IMcpCaller, IMcpToolContext } from '#admin/server/mcp/tools'
import { Timestamp } from 'firebase-admin/firestore'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runTool, toolErrorMessage } from '#admin/server/mcp/run'
import {
  createDraft,
  getPost,
  listPosts,
  listSeries,
  listTags,
  listWidgets,
  MCP_LIMITS,
  MCP_TOOL_SCOPES,
  McpToolError,
  prepareAgentBody,
  submitForReview,
  updateDraft
} from '#admin/server/mcp/tools'
import { createFakeFirestore } from './helpers/fakeFirestore'
import { createFakeMedia, mediaFile, mediaUrl } from './helpers/fakeMedia'

// The shared workflow code throws h3 errors through Nitro's auto-imported `createError`
vi.stubGlobal('createError', (options: { statusCode: number, statusMessage: string }) => Object.assign(new Error(options.statusMessage), options))

const palette: WidgetDescriptor = {
  key: 'palette',
  name: 'Palette',
  description: 'A color palette',
  props: {
    count: { type: 'number', label: 'Colors', default: 5, min: 2, max: 8 },
    mode: { type: 'enum', label: 'Mode', default: 'light', options: [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }] }
  }
}

const COVER = 'covers/color-theory/cover.webp'
const OG = 'seo/color-theory/og.png'

const context: IMcpToolContext = {
  widgets: { palette },
  media: createFakeMedia([
    mediaFile(COVER),
    mediaFile(OG, { contentType: 'image/png' }),
    mediaFile('posts/color-theory/wheel.png', { contentType: 'image/png' }),
    mediaFile('posts/misc/notes.pdf', { contentType: 'application/pdf' }),
    mediaFile('authors/user-1/me.webp')
  ]).media,
  uploads: null,
  blogOrigin: 'https://blog.example.com',
  defaultColor: '#6366f1',
  adminUrl: 'https://admin.example.com'
}

const caller: IMcpCaller = { uid: 'user-1', grantId: 'grant-1', actor: { uid: 'user-1', name: 'Ana' } }
const other: IMcpCaller = { uid: 'user-2', grantId: 'grant-2', actor: { uid: 'user-2', name: 'Ben' } }

const at = (ms: number) => Timestamp.fromMillis(ms)

function seed() {
  return createFakeFirestore({
    'tags/CSS': { name: 'CSS', slug: 'css', count: 4 },
    'tags/Design': { name: 'Design', slug: 'design', count: 9 },
    'series/color-basics': { name: 'Color basics', slug: 'color-basics', description: 'Start here' },
    'authors/user-1': { name: 'Ana Author', slug: 'ana', photoURL: 'https://blog.example.com/ana.png' },
    'posts/live-post': { title: 'Live', shortText: 'Public', isPublished: true, status: 'published', tags: ['CSS'], authorUuid: 'user-1', createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000 },
    'postContents/live-post': { contents: '<p>Published body</p>', updatedAt: 1_700_000_000_000 },
    'posts/my-draft': { title: 'Mine', isPublished: false, status: 'draft', tags: ['Design'], authorUuid: 'user-1', createdAt: at(1_750_000_000_000), updatedAt: at(1_750_000_000_000) },
    'postDrafts/my-draft': { contents: '<p>Working copy</p>', updatedAt: at(1_750_000_500_000) },
    'posts/their-draft': { title: 'Theirs', isPublished: false, status: 'draft', authorUuid: 'user-2', createdAt: at(1_740_000_000_000), updatedAt: at(1_740_000_000_000) },
    'posts/in-review': { title: 'Reviewing', isPublished: false, status: 'review', authorUuid: 'user-1', createdAt: at(1_730_000_000_000), updatedAt: at(1_730_000_000_000) },
    'posts/live-changes': { title: 'Live with changes', isPublished: true, status: 'changes', authorUuid: 'user-1', createdAt: at(1_720_000_000_000), updatedAt: at(1_720_000_000_000) },
    'posts/legacy': { title: 'Legacy', isPublished: true, createdAt: 1_600_000_000_000 }
  })
}

let fake: ReturnType<typeof seed>

beforeEach(() => {
  fake = seed()
})

async function expectRefusal(promise: Promise<unknown>, pattern: RegExp) {
  const error = await promise.then(() => null, caught => caught)
  expect(error).toBeInstanceOf(McpToolError)
  expect((error as Error).message).toMatch(pattern)
}

describe('tool scopes', () => {
  it('maps every read tool to posts:read, every draft tool to posts:write and upload_image to media:write', () => {
    expect(MCP_TOOL_SCOPES).toEqual({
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
      upload_image: 'media:write'
    })
  })

  it('has eleven tools, none that publishes, schedules, deletes, replaces or touches settings or users', () => {
    expect(Object.keys(MCP_TOOL_SCOPES)).toHaveLength(11)
    expect(Object.keys(MCP_TOOL_SCOPES).filter(name => /publish|schedule|delete|replace|remove|rename|move|setting|user|admin/.test(name))).toEqual([])
    // The media tools only read; the one tool that writes a file is upload_image, behind its own scope
    expect(Object.keys(MCP_TOOL_SCOPES).filter(name => name.includes('media'))).toEqual(['list_media', 'get_media'])
    expect(Object.entries(MCP_TOOL_SCOPES).filter(([, scope]) => scope === 'media:write').map(([name]) => name)).toEqual(['upload_image'])
  })
})

describe('list_posts', () => {
  it('lists newest first with resolved statuses', async () => {
    const result = await listPosts(fake.db)
    expect(result.posts.map(post => post.slug)).toEqual(['my-draft', 'their-draft', 'in-review', 'live-changes', 'live-post', 'legacy'])
    expect(result.posts.at(-1)).toMatchObject({ slug: 'legacy', status: 'published', isPublished: true, tags: [] })
    expect(result.total).toBe(6)
    expect(result.nextCursor).toBeNull()
  })

  it('filters and pages', async () => {
    expect((await listPosts(fake.db, { status: 'draft' })).posts.map(post => post.slug)).toEqual(['my-draft', 'their-draft'])
    expect((await listPosts(fake.db, { tag: 'CSS' })).posts.map(post => post.slug)).toEqual(['live-post'])

    const first = await listPosts(fake.db, { limit: 2 })
    expect(first.posts).toHaveLength(2)
    expect(first.nextCursor).toBe('2')
    const second = await listPosts(fake.db, { limit: 2, cursor: first.nextCursor })
    expect(second.posts.map(post => post.slug)).toEqual(['in-review', 'live-changes'])
    expect((await listPosts(fake.db, { limit: 9999 })).posts).toHaveLength(6)
  })

  it('rejects an unknown status', async () => {
    await expectRefusal(listPosts(fake.db, { status: 'archived' }), /status must be/)
  })
})

describe('get_post', () => {
  it('prefers the working draft and returns a revision', async () => {
    const post = await getPost(fake.db, { slug: 'my-draft' })
    expect(post).toMatchObject({ slug: 'my-draft', bodySource: 'draft', body: '<p>Working copy</p>', bodyTruncated: false, status: 'draft' })
    // The newer of the metadata and the draft body
    expect(post.revision).toBe(1_750_000_500_000)
  })

  it('falls back to the published body, or asks for it explicitly', async () => {
    expect(await getPost(fake.db, { slug: 'live-post' })).toMatchObject({ bodySource: 'published', body: '<p>Published body</p>' })
    expect(await getPost(fake.db, { slug: 'my-draft', version: 'published' })).toMatchObject({ bodySource: 'none', body: '' })
  })

  it('truncates very long bodies', async () => {
    fake.store.set('postDrafts/my-draft', { contents: 'x'.repeat(MCP_LIMITS.bodyRead + 10), updatedAt: at(1) })
    const post = await getPost(fake.db, { slug: 'my-draft' })
    expect(post.body).toHaveLength(MCP_LIMITS.bodyRead)
    expect(post.bodyTruncated).toBe(true)
  })

  it('refuses unknown and malformed slugs', async () => {
    await expectRefusal(getPost(fake.db, { slug: 'nope' }), /No post/)
    await expectRefusal(getPost(fake.db, { slug: '../admins/user-1' }), /slug must be/)
    await expectRefusal(getPost(fake.db, { slug: 'a/b' }), /slug must be/)
    await expectRefusal(getPost(fake.db, {}), /slug must be/)
  })
})

describe('list_tags, list_series, list_widgets', () => {
  it('lists tags by usage and series by name', async () => {
    expect((await listTags(fake.db)).tags).toEqual([{ name: 'Design', slug: 'design', count: 9 }, { name: 'CSS', slug: 'css', count: 4 }])
    expect((await listSeries(fake.db)).series).toEqual([{ slug: 'color-basics', name: 'Color basics', description: 'Start here' }])
  })

  it('lists widgets with a ready placeholder', () => {
    const [widget] = listWidgets(context).widgets
    expect(widget).toMatchObject({ key: 'palette', name: 'Palette' })
    expect(widget!.example).toBe(`<div data-blog-widget="palette" data-props='{"count":5,"mode":"light"}'></div>`)
    expect(listWidgets({ ...context, widgets: {} }).widgets).toEqual([])
  })
})

describe('prepareAgentBody', () => {
  it('sanitizes like a publish', () => {
    const { contents, warnings } = prepareAgentBody('<h2 style="color:red" onclick="x()">Hi</h2><script>alert(1)</script><p>Text <a href="javascript:x()">bad</a></p>', context)
    expect(contents).toBe('<h2>Hi</h2><p>Text <a>bad</a></p>')
    expect(warnings).toEqual([])
  })

  it('keeps only images from the media folders or the blog', () => {
    const kept = mediaUrl('posts/color-theory/wheel.png')
    const html = [
      '<p>A</p>',
      '<img src="https://evil.dev/pixel.gif">',
      '<img src="https://blog.example.com/a.png" alt="A">',
      `<img src="${kept}" alt="Wheel">`,
      `<img src="${mediaUrl('posts/x.png', 'other.appspot.com')}">`,
      `<img src="${mediaUrl('authors/user-1/me.webp')}">`,
      `<img src="${mediaUrl('logos/logo.svg')}">`,
      '<img src="https://blog.example.com.evil.dev/a.png">'
    ].join('')
    const { contents, warnings } = prepareAgentBody(html, context)
    expect(contents).toContain('https://blog.example.com/a.png')
    expect(contents).toContain(kept.replace(/&/g, '&amp;'))
    expect(contents).not.toContain('evil.dev')
    expect(contents).not.toContain('other.appspot.com')
    expect(contents).not.toContain('authors')
    expect(contents).not.toContain('logos')
    expect(warnings).toEqual([expect.stringMatching(/Removed 5 image.*list_media/)])
  })

  it('keeps no storage images without a media library, and no blog images without a blog URL', () => {
    const html = `<p>A</p><img src="${mediaUrl('posts/color-theory/wheel.png')}"><img src="https://blog.example.com/a.png">`
    expect(prepareAgentBody(html, { ...context, media: null }).warnings).toEqual([expect.stringMatching(/Removed 1 image/)])
    expect(prepareAgentBody(html, { ...context, blogOrigin: null }).warnings).toEqual([expect.stringMatching(/Removed 1 image/)])
  })

  it('normalizes known widgets and drops unknown ones', () => {
    const { contents, warnings } = prepareAgentBody(`<p>Intro</p><div data-blog-widget="palette" data-props='{"count":99,"mode":"neon","extra":"x"}'></div><div data-blog-widget="tracker" data-props="{}"></div>`, context)
    expect(contents).toContain('data-blog-widget="palette"')
    // Clamped to max, invalid enum back to the default, unknown prop dropped
    expect(contents).toContain('{&quot;count&quot;:8,&quot;mode&quot;:&quot;light&quot;}')
    expect(contents).not.toContain('tracker')
    expect(warnings).toEqual([expect.stringMatching(/unknown widget\(s\): tracker/)])
  })

  it('survives broken widget props', () => {
    const { contents } = prepareAgentBody('<div data-blog-widget="palette" data-props="not json"></div>', context)
    expect(contents).toContain('{&quot;count&quot;:5,&quot;mode&quot;:&quot;light&quot;}')
  })

  it('refuses empty, oversized and script-only bodies', () => {
    expect(() => prepareAgentBody('', context)).toThrow(/body is required/)
    expect(() => prepareAgentBody(undefined, context)).toThrow(/body is required/)
    expect(() => prepareAgentBody('x'.repeat(MCP_LIMITS.body + 1), context)).toThrow(/too long/)
    expect(() => prepareAgentBody('<script>alert(1)</script>', context)).toThrow(/no content left/)
  })
})

describe('create_draft', () => {
  const input = { title: 'Color Theory 101', body: '<p>Hello</p>', shortText: 'Intro', tags: ['CSS', 'Design'], seriesSlug: 'color-basics', seriesOrder: 2, seoTitle: 'Color theory' }

  it('creates a hidden draft with the body, the byline and a history event', async () => {
    const result = await createDraft(fake.db, caller, input, context)
    expect(result).toMatchObject({ slug: 'color-theory-101', status: 'draft', isPublished: false, adminUrl: 'https://admin.example.com/posts/color-theory-101', warnings: [] })

    const post = fake.store.get('posts/color-theory-101')!
    expect(post).toMatchObject({
      title: 'Color Theory 101',
      shortText: 'Intro',
      isPublished: false,
      status: 'draft',
      tags: ['CSS', 'Design'],
      seriesSlug: 'color-basics',
      seriesOrder: 2,
      seoTitle: 'Color theory',
      color: '#6366f1',
      authorUuid: 'user-1',
      authorName: 'Ana Author',
      authorSlug: 'ana',
      authorPhotoURL: 'https://blog.example.com/ana.png'
    })
    // Nothing that could make it public or put it in the workflow
    expect(post).not.toHaveProperty('publishAt')
    expect(post).not.toHaveProperty('review')
    expect(fake.store.has('postContents/color-theory-101')).toBe(false)
    expect(fake.store.get('postDrafts/color-theory-101')).toMatchObject({ contents: '<p>Hello</p>' })
    expect(result.revision).toBe(post.updatedAt.toMillis())

    const events = [...fake.store.entries()].filter(([path]) => path.startsWith('posts/color-theory-101/events/')).map(([, event]) => event)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'created', to: 'draft', actor: { uid: 'user-1', name: 'Ana' } })
    expect(events[0].note).toMatch(/MCP/)
  })

  it('falls back to the staff name without an author profile', async () => {
    await createDraft(fake.db, other, { title: 'By Ben', body: '<p>x</p>' }, context)
    expect(fake.store.get('posts/by-ben')).toMatchObject({ authorUuid: 'user-2', authorName: 'Ben', tags: [] })
    expect(fake.store.get('posts/by-ben')).not.toHaveProperty('authorSlug')
  })

  it('never overwrites an existing slug', async () => {
    await expectRefusal(createDraft(fake.db, caller, { ...input, slug: 'my-draft' }, context), /already exists/)
    await expectRefusal(createDraft(fake.db, caller, { ...input, slug: 'live-post' }, context), /already exists/)
    expect(fake.store.get('posts/my-draft')).toMatchObject({ title: 'Mine' })
    expect(fake.store.get('postDrafts/my-draft')).toMatchObject({ contents: '<p>Working copy</p>' })

    // An orphan body under the slug blocks it too
    fake.store.set('postContents/orphan', { contents: '<p>old</p>' })
    await expectRefusal(createDraft(fake.db, caller, { ...input, slug: 'orphan' }, context), /already exists/)
  })

  it('validates every field', async () => {
    const attempt = (overrides: Record<string, unknown>) => createDraft(fake.db, caller, { ...input, ...overrides }, context)
    await expectRefusal(attempt({ title: '' }), /title is required/)
    await expectRefusal(attempt({ title: 'x'.repeat(MCP_LIMITS.title + 1) }), /title must be/)
    await expectRefusal(attempt({ slug: 'Not A Slug' }), /slug must be/)
    await expectRefusal(attempt({ slug: 'a/b' }), /slug must be/)
    await expectRefusal(attempt({ slug: 'x'.repeat(MCP_LIMITS.slug + 1) }), /slug must be/)
    await expectRefusal(attempt({ shortText: 'x'.repeat(MCP_LIMITS.shortText + 1) }), /shortText must be/)
    await expectRefusal(attempt({ seoTitle: 'x'.repeat(61) }), /seoTitle must be/)
    await expectRefusal(attempt({ seoDescription: 'x'.repeat(161) }), /seoDescription must be/)
    await expectRefusal(attempt({ tags: ['CSS', 'Made up'] }), /Unknown tag\(s\): Made up/)
    await expectRefusal(attempt({ tags: 'CSS' }), /tags must be/)
    await expectRefusal(attempt({ tags: Array.from({ length: 9 }, (_, index) => `t${index}`) }), /at most 8 tags/)
    await expectRefusal(attempt({ seriesSlug: 'missing' }), /Unknown series/)
    await expectRefusal(attempt({ seriesSlug: undefined, seriesOrder: 1 }), /seriesOrder needs/)
    await expectRefusal(attempt({ seriesOrder: 0 }), /seriesOrder must be/)
    await expectRefusal(attempt({ color: 'red' }), /color must be/)
    await expectRefusal(attempt({ body: '' }), /body is required/)
    expect([...fake.store.keys()].filter(path => path.startsWith('posts/color-theory'))).toEqual([])
  })

  it('sets the cover and the social image from the media library', async () => {
    // The agent may send another URL form for the same object; the listing's URL is what is stored
    const result = await createDraft(fake.db, caller, { ...input, coverUrl: `https://storage.googleapis.com/demo.appspot.com/${COVER}`, coverAlt: ' A color wheel on a desk ', ogImageUrl: mediaUrl(OG) }, context)
    expect(result.warnings).toEqual([])
    expect(fake.store.get('posts/color-theory-101')).toMatchObject({
      imageURL: mediaUrl(COVER),
      imagePath: COVER,
      imageAlt: 'A color wheel on a desk',
      ogImageURL: mediaUrl(OG)
    })
    expect(await getPost(fake.db, { slug: 'color-theory-101' })).toMatchObject({ imageURL: mediaUrl(COVER), imageAlt: 'A color wheel on a desk', ogImageURL: mediaUrl(OG) })
  })

  it('allows one cover on several posts', async () => {
    await createDraft(fake.db, caller, { ...input, coverUrl: mediaUrl(COVER), coverAlt: 'A wheel' }, context)
    await createDraft(fake.db, caller, { ...input, slug: 'second', coverUrl: mediaUrl(COVER), coverAlt: 'A wheel' }, context)
    expect(fake.store.get('posts/second')).toMatchObject({ imagePath: COVER })
  })

  it('refuses images from elsewhere, and writes nothing', async () => {
    const attempt = (overrides: Record<string, unknown>) => createDraft(fake.db, caller, { ...input, ...overrides }, context)
    await expectRefusal(attempt({ coverUrl: mediaUrl(COVER) }), /coverAlt is required/)
    await expectRefusal(attempt({ coverUrl: mediaUrl(COVER), coverAlt: 'x'.repeat(MCP_LIMITS.imageAlt + 1) }), /coverAlt must be 160 characters/)
    await expectRefusal(attempt({ coverAlt: 'Orphan alt' }), /coverAlt needs a coverUrl/)
    await expectRefusal(attempt({ coverUrl: 'https://images.unsplash.com/photo-1', coverAlt: 'A' }), /coverUrl must be the url of an image in this blog's media library.*list_media/)
    await expectRefusal(attempt({ coverUrl: mediaUrl(COVER, 'other.appspot.com'), coverAlt: 'A' }), /coverUrl must be/)
    await expectRefusal(attempt({ coverUrl: COVER, coverAlt: 'A' }), /coverUrl must be/)
    await expectRefusal(attempt({ coverUrl: mediaUrl('authors/user-1/me.webp'), coverAlt: 'A' }), /coverUrl must be/)
    await expectRefusal(attempt({ coverUrl: mediaUrl('covers/missing.webp'), coverAlt: 'A' }), /not in the media library.*list_media/)
    await expectRefusal(attempt({ coverUrl: mediaUrl('posts/misc/notes.pdf'), coverAlt: 'A' }), /not an image/)
    await expectRefusal(attempt({ ogImageUrl: 'https://evil.dev/og.png' }), /ogImageUrl must be/)
    await expectRefusal(createDraft(fake.db, caller, { ...input, coverUrl: mediaUrl(COVER), coverAlt: 'A' }, { ...context, media: null }), /no media library/)
    expect([...fake.store.keys()].filter(path => path.startsWith('posts/color-theory') || path.startsWith('postDrafts/color-theory'))).toEqual([])
  })

  it('ignores fields that are not part of the contract', async () => {
    await createDraft(fake.db, caller, { ...input, isPublished: true, status: 'published', publishAt: 1, authorUuid: 'user-2' } as never, context)
    expect(fake.store.get('posts/color-theory-101')).toMatchObject({ isPublished: false, status: 'draft', authorUuid: 'user-1' })
    expect(fake.store.get('posts/color-theory-101')).not.toHaveProperty('publishAt')
  })
})

describe('update_draft', () => {
  const REVISION = 1_750_000_500_000

  it('updates metadata and body and returns the new revision', async () => {
    const result = await updateDraft(fake.db, caller, { slug: 'my-draft', ifUpdatedAt: REVISION, title: 'Mine, edited', body: '<p>New body</p>', tags: ['CSS'] }, context)
    expect(fake.store.get('posts/my-draft')).toMatchObject({ title: 'Mine, edited', tags: ['CSS'], isPublished: false, status: 'draft' })
    expect(fake.store.get('postDrafts/my-draft')).toMatchObject({ contents: '<p>New body</p>' })
    expect(result.revision).toBe(fake.store.get('posts/my-draft')!.updatedAt.toMillis())
    expect(result.revision).toBeGreaterThan(REVISION)
  })

  it('clears optional fields with an empty string', async () => {
    fake.store.set('posts/my-draft', { ...fake.store.get('posts/my-draft'), shortText: 'Old', seriesSlug: 'color-basics', seriesOrder: 1 })
    await updateDraft(fake.db, caller, { slug: 'my-draft', ifUpdatedAt: REVISION, shortText: '', seriesSlug: '' }, context)
    const post = fake.store.get('posts/my-draft')!
    expect(post).not.toHaveProperty('shortText')
    expect(post).not.toHaveProperty('seriesSlug')
    expect(post).not.toHaveProperty('seriesOrder')
  })

  it('sets, changes the alt of, and clears the cover and the social image', async () => {
    const result = await updateDraft(fake.db, caller, { slug: 'my-draft', ifUpdatedAt: REVISION, coverUrl: mediaUrl(COVER), coverAlt: 'A wheel', ogImageUrl: mediaUrl(OG) }, context)
    expect(fake.store.get('posts/my-draft')).toMatchObject({ imageURL: mediaUrl(COVER), imagePath: COVER, imageAlt: 'A wheel', ogImageURL: mediaUrl(OG) })

    const second = await updateDraft(fake.db, caller, { slug: 'my-draft', ifUpdatedAt: result.revision, coverAlt: 'A color wheel' }, context)
    expect(fake.store.get('posts/my-draft')).toMatchObject({ imageURL: mediaUrl(COVER), imageAlt: 'A color wheel' })

    await updateDraft(fake.db, caller, { slug: 'my-draft', ifUpdatedAt: second.revision, coverUrl: '', ogImageUrl: '' }, context)
    const post = fake.store.get('posts/my-draft')!
    for (const field of ['imageURL', 'imagePath', 'imageAlt', 'ogImageURL'])
      expect(post).not.toHaveProperty(field)
  })

  it('refuses alt text without a cover and images from elsewhere, and writes nothing', async () => {
    const attempt = (overrides: Record<string, unknown>) => updateDraft(fake.db, caller, { slug: 'my-draft', ifUpdatedAt: REVISION, ...overrides }, context)
    await expectRefusal(attempt({ coverAlt: 'A wheel' }), /this post has none yet/)
    await expectRefusal(attempt({ coverAlt: '' }), /coverAlt cannot be empty/)
    await expectRefusal(attempt({ coverUrl: mediaUrl(COVER) }), /coverAlt is required/)
    await expectRefusal(attempt({ coverUrl: '', coverAlt: 'A' }), /while removing the cover/)
    await expectRefusal(attempt({ title: 'Changed', coverUrl: 'https://evil.dev/a.png', coverAlt: 'A' }), /coverUrl must be/)
    await expectRefusal(attempt({ title: 'Changed', ogImageUrl: mediaUrl(OG, 'other.appspot.com') }), /ogImageUrl must be/)
    await expectRefusal(attempt({ title: 'Changed', ogImageUrl: mediaUrl('logos/logo.svg') }), /ogImageUrl must be/)
    expect(fake.store.get('posts/my-draft')).toMatchObject({ title: 'Mine' })
    expect(fake.store.get('posts/my-draft')).not.toHaveProperty('imageURL')
    expect(fake.store.get('posts/my-draft')).not.toHaveProperty('imageAlt')
  })

  it('still refuses live posts and other authors when only an image changes', async () => {
    const attempt = (slug: string) => updateDraft(fake.db, caller, { slug, ifUpdatedAt: 1, coverUrl: mediaUrl(COVER), coverAlt: 'A wheel', ogImageUrl: mediaUrl(OG) }, context)
    await expectRefusal(attempt('live-post'), /is live/)
    await expectRefusal(attempt('live-changes'), /is live/)
    await expectRefusal(attempt('their-draft'), /another author/)
    expect(fake.store.get('posts/live-post')).not.toHaveProperty('imageURL')
    expect(fake.store.get('posts/live-changes')).not.toHaveProperty('ogImageURL')
  })

  it('fails when the post changed since it was read', async () => {
    await expectRefusal(updateDraft(fake.db, caller, { slug: 'my-draft', ifUpdatedAt: REVISION - 1, title: 'Stale' }, context), /changed since you read it/)
    await expectRefusal(updateDraft(fake.db, caller, { slug: 'my-draft', title: 'No token' }, context), /ifUpdatedAt is required/)
    expect(fake.store.get('posts/my-draft')).toMatchObject({ title: 'Mine' })
  })

  it('refuses live posts, posts in the workflow and other authors', async () => {
    const attempt = (slug: string, as = caller) => updateDraft(fake.db, as, { slug, ifUpdatedAt: 1, title: 'Hijack' }, context)
    await expectRefusal(attempt('live-post'), /is live/)
    // Live with changes requested: its metadata is public the moment it is written
    await expectRefusal(attempt('live-changes'), /is live/)
    await expectRefusal(attempt('in-review'), /post is review/)
    await expectRefusal(attempt('their-draft'), /another author/)
    await expectRefusal(attempt('my-draft', other), /another author/)
    await expectRefusal(attempt('legacy'), /is live/)
    await expectRefusal(attempt('missing'), /No post/)
    expect(fake.store.get('posts/live-post')).toMatchObject({ title: 'Live' })
    expect(fake.store.get('posts/their-draft')).toMatchObject({ title: 'Theirs' })
  })

  it('needs something to change and validates it', async () => {
    await expectRefusal(updateDraft(fake.db, caller, { slug: 'my-draft', ifUpdatedAt: REVISION }, context), /Nothing to update/)
    await expectRefusal(updateDraft(fake.db, caller, { slug: 'my-draft', ifUpdatedAt: REVISION, tags: ['Nope'] }, context), /Unknown tag/)
    await expectRefusal(updateDraft(fake.db, caller, { slug: 'my-draft', ifUpdatedAt: REVISION, title: '' }, context), /title is required/)
  })

  it('cannot change workflow or ownership fields', async () => {
    await updateDraft(fake.db, caller, { slug: 'my-draft', ifUpdatedAt: REVISION, title: 'Ok', isPublished: true, status: 'published', authorUuid: 'user-2' } as never, context)
    expect(fake.store.get('posts/my-draft')).toMatchObject({ title: 'Ok', isPublished: false, status: 'draft', authorUuid: 'user-1' })
  })
})

describe('submit_for_review', () => {
  it('moves the caller\'s draft into review with a history event', async () => {
    const result = await submitForReview(fake.db, caller, { slug: 'my-draft', note: 'Ready' })
    expect(result).toEqual({ slug: 'my-draft', status: 'review', isPublished: false })
    expect(fake.store.get('posts/my-draft')).toMatchObject({ status: 'review', isPublished: false })
    expect(fake.store.get('posts/my-draft')).not.toHaveProperty('review')
    expect(fake.store.get('postReviews/my-draft')).toMatchObject({ round: 1, note: 'Ready', submittedBy: { uid: 'user-1', name: 'Ana' } })
    const events = [...fake.store.entries()].filter(([path]) => path.startsWith('posts/my-draft/events/')).map(([, event]) => event)
    expect(events).toEqual([expect.objectContaining({ type: 'submitted', from: 'draft', to: 'review', note: 'Ready' })])
  })

  it('refuses live posts, other authors and posts already in review', async () => {
    await expectRefusal(submitForReview(fake.db, caller, { slug: 'live-post' }), /is live/)
    await expectRefusal(submitForReview(fake.db, caller, { slug: 'live-changes' }), /is live/)
    await expectRefusal(submitForReview(fake.db, caller, { slug: 'their-draft' }), /another author/)
    await expectRefusal(submitForReview(fake.db, caller, { slug: 'in-review' }), /post is review/)
    await expectRefusal(submitForReview(fake.db, caller, { slug: 'my-draft', note: 'x'.repeat(1001) }), /note must be/)
    expect(fake.store.get('posts/live-post')).toMatchObject({ status: 'published' })
  })

  it('reports a missing post through the workflow error', async () => {
    const error = await submitForReview(fake.db, caller, { slug: 'missing' }).then(() => null, caught => caught)
    expect(toolErrorMessage(error)).toBe('Post not found.')
  })
})

describe('runTool', () => {
  const entry = { tool: 'create_draft', uid: 'user-1', grantId: 'grant-1' }

  it('returns JSON and audits the slug on success', async () => {
    const audit = vi.fn<(entry: IMcpAuditEntry) => void>()
    const result = await runTool(entry, async () => ({ slug: 'a-post', status: 'draft' }), audit)
    expect(result.isError).toBeUndefined()
    expect(JSON.parse(result.content[0]!.text)).toEqual({ slug: 'a-post', status: 'draft' })
    expect(audit).toHaveBeenCalledWith({ ...entry, ok: true, slug: 'a-post' })
  })

  it('shows refusals to the agent and hides internal errors', async () => {
    const audit = vi.fn<(entry: IMcpAuditEntry) => void>()
    const refused = await runTool(entry, () => {
      throw new McpToolError('Unknown tag(s): X.')
    }, audit)
    expect(refused).toEqual({ isError: true, content: [{ type: 'text', text: 'Unknown tag(s): X.' }] })

    const crashed = await runTool(entry, () => {
      throw new Error('ECONNRESET 10.0.0.5:8080 service-account@project')
    }, audit)
    expect(crashed.isError).toBe(true)
    expect(crashed.content[0]!.text).not.toMatch(/ECONNRESET|service-account/)
    expect(audit).toHaveBeenLastCalledWith(expect.objectContaining({ ok: false, error: expect.stringContaining('ECONNRESET') }))
  })

  it('passes through 4xx workflow messages only', () => {
    expect(toolErrorMessage({ statusCode: 409, statusMessage: 'Cannot submit a post that is review' })).toBe('Cannot submit a post that is review.')
    expect(toolErrorMessage({ statusCode: 500, statusMessage: 'Firestore exploded' })).toBeNull()
    expect(toolErrorMessage(new Error('boom'))).toBeNull()
  })
})
