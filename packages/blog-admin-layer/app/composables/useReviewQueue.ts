import type { IPost, IPostReview, IStaffPost } from '@giancarlosgza/blog-core'
import { where } from 'firebase/firestore'
import { REVIEW_QUEUE_STATUSES } from '#admin/shared/utils/post-status'

/** Submitted, sent back and scheduled posts, each joined with its staff-only review. */
export function useReviewQueue() {
  const postDocs = useFirebaseCollection<IPost>({ collectionPath: 'posts', orderByField: null, docsLimit: null })
  const reviewDocs = useFirebaseCollection<IPostReview & { id: string }>({ collectionPath: 'postReviews', orderByField: null, docsLimit: null })
  const posts = ref<IStaffPost[]>([])

  const error = computed(() => postDocs.error.value ?? reviewDocs.error.value)
  const isLoading = computed(() => postDocs.isLoading.value || reviewDocs.isLoading.value)

  async function fetchQueue(): Promise<void> {
    await Promise.all([
      postDocs.fetchDocs([where('status', 'in', REVIEW_QUEUE_STATUSES)]),
      reviewDocs.fetchDocs()
    ])
    const reviews = new Map(reviewDocs.documents.value.map(({ id, ...review }) => [id, review]))
    posts.value = postDocs.documents.value.map((post) => {
      const review = reviews.get(post.id ?? '')
      return review ? { ...post, review } : post
    })
  }

  return { posts, error, isLoading, fetchQueue }
}
