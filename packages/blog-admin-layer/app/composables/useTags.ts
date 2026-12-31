import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { useFirestore } from 'vuefire'

/** Writes `tags/{name}` docs. Posts reference a tag by its name, so only the slug can change. */
export function useTags() {
  const db = useFirestore()

  /** Throws `ContentExistsError` when the name is taken. */
  async function createTag(name: string, slug: string): Promise<void> {
    const id = name.trim()
    const tagRef = doc(db, 'tags', id)
    if ((await getDoc(tagRef)).exists())
      throw new ContentExistsError('tag')

    await setDoc(tagRef, {
      name: id,
      slug: slug.trim() || toSlug(id),
      count: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    })
  }

  async function updateTagSlug(id: string, slug: string): Promise<void> {
    await setDoc(doc(db, 'tags', id), {
      slug: slug.trim() || toSlug(id),
      updatedAt: serverTimestamp()
    }, { merge: true })
  }

  async function deleteTag(id: string): Promise<void> {
    await deleteDoc(doc(db, 'tags', id))
  }

  return { createTag, updateTagSlug, deleteTag }
}
