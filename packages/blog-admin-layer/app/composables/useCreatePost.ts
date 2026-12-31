import { doc, getDoc, setDoc, Timestamp } from 'firebase/firestore'
import { useFirestore } from 'vuefire'

/** Creates a hidden draft at `posts/{slug}`. */
export function useCreatePost() {
  const db = useFirestore()

  /** Throws `ContentExistsError` when the slug is taken. */
  async function createPost(slug: string, { title, color }: { title: string, color: string }): Promise<void> {
    const postRef = doc(db, 'posts', slug)
    if ((await getDoc(postRef)).exists())
      throw new ContentExistsError('post')

    const now = Timestamp.now()
    await setDoc(postRef, {
      title: title || slug,
      color,
      isPublished: false,
      status: 'draft',
      createdAt: now,
      updatedAt: now
    })
  }

  return { createPost }
}
