import type { IAuthor } from '@giancarlosgza/blog-core'
import { addDoc, collection, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { useFirestore } from 'vuefire'

/** Reads and writes `authors/{uid}` profiles. */
export function useAuthors() {
  const db = useFirestore()

  async function getAuthor(id: string): Promise<IAuthor | null> {
    const snapshot = await getDoc(doc(db, 'authors', id))
    return snapshot.exists() ? { id: snapshot.id, uid: snapshot.id, ...authorFormFields(snapshot.data()) } : null
  }

  async function createAuthor(form: IAuthor): Promise<void> {
    await addDoc(collection(db, 'authors'), {
      ...authorPayload(form),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    })
  }

  async function updateAuthor(id: string, form: IAuthor): Promise<void> {
    await setDoc(doc(db, 'authors', id), {
      ...authorPayload(form),
      updatedAt: serverTimestamp()
    }, { merge: true })
  }

  return { getAuthor, createAuthor, updateAuthor }
}
