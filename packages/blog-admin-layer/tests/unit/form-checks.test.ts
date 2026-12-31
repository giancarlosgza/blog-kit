import type { IPostEditorForm } from '#admin/app/composables/usePostEditor'
import { describe, expect, it } from 'vitest'
import { countChangedFields, getAuthorFormChecks, getPostCreateChecks, getPostMissingFields, getPostSaveChecks, getSettingsFormChecks } from '#admin/app/utils/form-checks'

function postForm(fields: Partial<IPostEditorForm> = {}): IPostEditorForm {
  return { title: '', shortText: '', authorId: '', authorName: '', imageURL: '', ogImageURL: '', canonicalURL: '', featured: false, featuredOrder: null, ...fields } as IPostEditorForm
}
function pendingIds(checks: { id: string, isValid: boolean }[]): string[] {
  return checks.filter(check => !check.isValid).map(check => check.id)
}

describe('post checks', () => {
  it('needs a title and a slug to create', () => {
    expect(pendingIds(getPostCreateChecks({ title: ' ', slug: '' }))).toEqual(['title', 'slug'])
    expect(pendingIds(getPostCreateChecks({ title: 'Hello', slug: 'hello' }))).toEqual([])
  })

  it('lets an empty draft save', () => {
    expect(pendingIds(getPostSaveChecks(postForm()))).toEqual([])
  })

  it('stops a draft with invalid values', () => {
    const form = postForm({ featured: true, featuredOrder: 0, ogImageURL: '/image.png', canonicalURL: 'example' })
    expect(pendingIds(getPostSaveChecks(form))).toEqual(['featured-order', 'seo-og-image', 'seo-canonical'])
    expect(pendingIds(getPostSaveChecks(postForm({ featured: false, featuredOrder: 0 })))).toEqual([])
  })

  it('lists what a post still misses before publishing', () => {
    expect(getPostMissingFields(postForm())).toEqual(['Title', 'Excerpt', 'Author', 'Cover'])
    expect(getPostMissingFields(postForm({ title: 'A', shortText: 'B', authorName: 'C', imageURL: 'D' }))).toEqual([])
  })
})

describe('getAuthorFormChecks', () => {
  it('needs a name', () => {
    expect(pendingIds(getAuthorFormChecks({ name: '' } as any))).toEqual(['name'])
  })
})

describe('getSettingsFormChecks', () => {
  it('needs every text field and a full blog URL', () => {
    const form = { blogName: 'Blog', blogDescription: 'About color', blogKeywords: 'css', blogURL: 'https://blog.example.com' }
    expect(pendingIds(getSettingsFormChecks({ blogName: '' }))).toEqual(['blog-name', 'blog-description', 'blog-keyword', 'blog-url'])
    expect(pendingIds(getSettingsFormChecks({ ...form, blogURL: 'example' }))).toEqual(['blog-url'])
    expect(pendingIds(getSettingsFormChecks(form))).toEqual([])
  })
})

describe('countChangedFields', () => {
  it('counts the edited fields and treats empty values as the same', () => {
    expect(countChangedFields({ a: '', b: ['x'], c: 1 }, { a: null, b: ['x'], c: 1 })).toBe(0)
    expect(countChangedFields({ a: '', b: ['x'] }, { a: 'New', b: ['x', 'y'], d: undefined })).toBe(2)
  })
})
