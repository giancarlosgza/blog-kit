import type { IPost } from '@giancarlosgza/blog-core'
import { describe, expect, it } from 'vitest'
import { authorFormFields, authorPayload } from '#admin/app/utils/authors'
import { emptyPostForm, postAuthorFields, postFormFields } from '#admin/app/utils/post-form'

describe('author form', () => {
  it('fills missing fields and leaves the rest of the doc out', () => {
    expect(authorFormFields({ name: 'Ana', username: 'ana' })).toEqual({ name: 'Ana', slug: '', photoURL: '', description: '', profileLink: '' })
  })

  it('trims on save and derives a blank slug from the name', () => {
    expect(authorPayload({ name: ' Ana Ruiz ', slug: ' ', description: ' Bio ' })).toEqual({ name: 'Ana Ruiz', slug: 'ana-ruiz', photoURL: '', description: 'Bio', profileLink: '' })
    expect(authorPayload({ name: 'Ana', slug: ' custom ' }).slug).toBe('custom')
  })
})

describe('postFormFields', () => {
  const post: IPost = { title: 'T', isPublished: true, authorUuid: 'u1', authorName: 'Ana', tags: ['CSS'], seoTitle: 'S', featured: true }

  it('hydrates the form and selects an author whose profile exists', () => {
    expect(postFormFields(post, [{ id: 'u1' }], '#111111')).toEqual({
      ...emptyPostForm('#111111'),
      title: 'T',
      authorId: 'u1',
      authorUuid: 'u1',
      authorName: 'Ana',
      tags: ['CSS'],
      seoTitle: 'S',
      featured: true
    })
  })

  it('leaves the author unselected without a profile and reads the legacy name', () => {
    const form = postFormFields({ title: 'T', isPublished: false, author: 'Old', authorUuid: 'gone', color: '#222222' }, [], '#111111')
    expect(form).toMatchObject({ authorId: '', authorUuid: 'gone', authorName: 'Old', color: '#222222' })
  })
})

describe('postAuthorFields', () => {
  it('copies the selected profile, or keeps what the post had', () => {
    expect(postAuthorFields({ authorName: 'Old', authorUuid: 'x' }, { id: 'u1', name: 'Ana' })).toEqual({ authorUuid: 'u1', authorName: 'Ana', authorPhotoURL: '', authorSlug: '' })
    expect(postAuthorFields({ authorName: 'Old', authorUuid: '' }, null)).toEqual({ authorName: 'Old' })
  })
})
