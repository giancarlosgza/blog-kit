import type { IAuthor, ISettings } from '@giancarlosgza/blog-core'
import type { IPostEditorForm } from '#admin/app/composables/usePostEditor'
import { isAbsoluteHttpUrl } from '#admin/app/utils/blog'
import { isValidOrder } from '#admin/app/utils/post-series'

export interface IFormCheck {
  id: string
  label: string
  message: string
  isValid: boolean
}

function hasText(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0
}
function check(id: string, label: string, message: string, isValid: boolean): IFormCheck {
  return { id, label, message, isValid }
}
function isOptionalUrl(value: string): boolean {
  return !value.trim() || isAbsoluteHttpUrl(value)
}

/** Required fields to create a post, in page order. */
export function getPostCreateChecks(form: { title: string, slug: string }): IFormCheck[] {
  return [
    check('title', 'Title', 'Add a title', hasText(form.title)),
    check('slug', 'Slug', 'Add a slug', hasText(form.slug))
  ]
}

/** What stops a post draft from saving, in page order. Empty fields never do. */
export function getPostSaveChecks(form: IPostEditorForm): IFormCheck[] {
  return [
    check('featured-order', 'Featured order', 'Use a whole number from 1', !form.featured || form.featuredOrder === null || isValidOrder(form.featuredOrder)),
    check('seo-og-image', 'Social image URL', 'Use an absolute http(s) URL', isOptionalUrl(form.ogImageURL)),
    check('seo-canonical', 'Canonical URL', 'Use an absolute http(s) URL', isOptionalUrl(form.canonicalURL))
  ]
}

/** What a post should have before it goes live, as labels. A reminder: publishing without them is allowed. */
export function getPostMissingFields(form: IPostEditorForm): string[] {
  const fields: [string, boolean][] = [
    ['Title', hasText(form.title)],
    ['Excerpt', hasText(form.shortText)],
    ['Author', hasText(form.authorId) || hasText(form.authorName)],
    ['Cover', hasText(form.imageURL)]
  ]
  return fields.filter(([, isFilled]) => !isFilled).map(([label]) => label)
}

/** Required fields of the author form. */
export function getAuthorFormChecks(form: IAuthor): IFormCheck[] {
  return [
    check('name', 'Name', 'Add a name', hasText(form.name))
  ]
}

/** Required fields of the blog settings, in page order. */
export function getSettingsFormChecks(form: ISettings): IFormCheck[] {
  const hasUrl = hasText(form.blogURL)
  return [
    check('blog-name', 'Blog name', 'Add a blog name', hasText(form.blogName)),
    check('blog-description', 'Description', 'Add a description', hasText(form.blogDescription)),
    check('blog-keyword', 'Keywords', 'Add at least one keyword', hasText(form.blogKeywords)),
    check('blog-url', 'Blog URL', hasUrl ? 'Use an absolute http(s) URL' : 'Add the blog URL', hasUrl && isAbsoluteHttpUrl(form.blogURL!))
  ]
}

/** Counts the fields that differ between two snapshots; empty, null and missing are the same. */
export function countChangedFields(saved: object, current: object): number {
  const serialize = (value: unknown) => JSON.stringify(value === '' ? null : value ?? null)
  const before = saved as Record<string, unknown>
  const after = current as Record<string, unknown>
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...keys].filter(key => serialize(before[key]) !== serialize(after[key])).length
}
