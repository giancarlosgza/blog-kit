import type { IAuthor, IPost } from '@giancarlosgza/blog-core'
import type { IPostEditorForm } from '#admin/app/composables/usePostEditor'
import { postSeoFormFields } from '#admin/app/utils/blog'
import { postSeriesFormFields } from '#admin/app/utils/post-series'

/** Blank post editor form. */
export function emptyPostForm(color: string): IPostEditorForm {
  return {
    title: '',
    shortText: '',
    authorId: '',
    authorName: '',
    authorUuid: '',
    imageURL: '',
    imageAlt: '',
    color,
    tags: [],
    seoTitle: '',
    seoDescription: '',
    ogImageURL: '',
    canonicalURL: '',
    noindex: false,
    seriesSlug: '',
    seriesOrder: null,
    isNewSeries: false,
    newSeriesName: '',
    newSeriesDescription: '',
    featured: false,
    featuredOrder: null
  }
}

/** Editor form hydrated from a post doc. The author stays selected only while its profile exists. */
export function postFormFields(post: IPost, authors: Pick<IAuthor, 'id'>[], defaultColor: string): IPostEditorForm {
  const authorUuid = post.authorUuid || ''
  return {
    ...emptyPostForm(post.color || defaultColor),
    title: post.title || '',
    shortText: post.shortText || '',
    authorId: authorUuid && authors.some(author => author.id === authorUuid) ? authorUuid : '',
    authorName: post.authorName || post.author || '',
    authorUuid,
    imageURL: post.imageURL || '',
    tags: post.tags || [],
    ...postSeoFormFields(post),
    ...postSeriesFormFields(post)
  }
}

/** Author fields copied onto the post, or the stored ones when no profile is selected. */
export function postAuthorFields(form: Pick<IPostEditorForm, 'authorName' | 'authorUuid'>, author: IAuthor | null): Partial<IPost> {
  if (author) {
    return {
      authorUuid: author.id,
      authorName: author.name,
      authorPhotoURL: author.photoURL ?? '',
      authorSlug: author.slug ?? ''
    }
  }
  return {
    authorName: form.authorName,
    ...(form.authorUuid ? { authorUuid: form.authorUuid } : {})
  }
}
