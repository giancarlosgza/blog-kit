import type { IAuthor } from '@giancarlosgza/blog-core'
import { toSlug } from '@giancarlosgza/blog-core'

type TAuthorFields = Required<Pick<IAuthor, 'name' | 'slug' | 'photoURL' | 'description' | 'profileLink'>>

/** The author fields the form edits, blank when the doc lacks them. */
export function authorFormFields(author: Partial<IAuthor>): TAuthorFields {
  return {
    name: author.name ?? '',
    slug: author.slug ?? '',
    photoURL: author.photoURL ?? '',
    description: author.description ?? '',
    profileLink: author.profileLink ?? ''
  }
}

/** Trimmed author fields to save; a blank slug follows the name. */
export function authorPayload(form: Partial<IAuthor>): TAuthorFields {
  const fields = authorFormFields(form)
  return {
    name: fields.name.trim(),
    slug: fields.slug.trim() || toSlug(fields.name),
    photoURL: fields.photoURL.trim(),
    description: fields.description.trim(),
    profileLink: fields.profileLink.trim()
  }
}
