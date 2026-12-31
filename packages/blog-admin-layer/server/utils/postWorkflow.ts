import type { IPostActor, IPostEvent, IPostReview, IStaffPost, PostStatus } from '@giancarlosgza/blog-core'
import type { DocumentReference, Firestore, Transaction, UpdateData } from 'firebase-admin/firestore'
import type { H3Event } from 'h3'
import { getApp } from 'firebase-admin/app'
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore'
import { canSubmitForReview, resolvePostStatus } from '#admin/shared/utils/post-status'

export interface IWorkflowCaller {
  uid: string
  role: 'admin' | 'editor'
  actor: IPostActor
}

/** Workflow fields sent back so the client can patch its copy without refetching. */
export interface IWorkflowResponse {
  ok: true
  slug: string
  status: PostStatus
  isPublished: boolean
  publishAt: number | null
  review: IPostReview | null
}

export function workflowDb(): Firestore {
  return getFirestore(getApp())
}

/** Reads `slug` from the JSON body; slashes would address another collection path. */
export async function readWorkflowBody<T extends Record<string, unknown>>(event: H3Event): Promise<{ slug: string } & Partial<T>> {
  const body = await readBody(event)
  const slug = typeof body?.slug === 'string' ? body.slug.trim() : ''
  if (!slug || slug.includes('/'))
    throw createError({ statusCode: 400, statusMessage: 'Missing or invalid slug' })
  return { ...(body ?? {}), slug }
}

/** Display name for history entries from an `admins/{uid}` doc; falls back to the email local part, then the uid. */
export function actorFromAdmin(uid: string, data: Record<string, unknown> = {}): IPostActor {
  const email = typeof data.email === 'string' ? data.email : ''
  const name = [data.displayName, data.name].find(value => typeof value === 'string' && value.trim()) as string | undefined
  return { uid, name: name?.trim() || email.split('@')[0] || uid }
}

export async function resolveActor(db: Firestore, uid: string): Promise<IPostActor> {
  const snap = await db.collection('admins').doc(uid).get()
  return actorFromAdmin(uid, snap.data())
}

export async function requireWorkflowCaller(event: H3Event, adminOnly = false): Promise<IWorkflowCaller> {
  const { uid, role } = adminOnly ? await requireAdmin(event) : await requireStaff(event)
  return { uid, role, actor: await resolveActor(workflowDb(), uid) }
}

export function postRef(db: Firestore, slug: string): DocumentReference {
  return db.collection('posts').doc(slug)
}

/** The post's review, kept apart because a published post's own document is public. */
function reviewRef(ref: DocumentReference): DocumentReference {
  return ref.firestore.collection('postReviews').doc(ref.id)
}

/** Loads the post and its review inside a transaction; 404 when the post does not exist. */
export async function readPostInTransaction(tx: Transaction, ref: DocumentReference): Promise<IStaffPost> {
  const [snap, reviewSnap] = await Promise.all([tx.get(ref), tx.get(reviewRef(ref))])
  if (!snap.exists)
    throw createError({ statusCode: 404, statusMessage: 'Post not found' })
  const post = snap.data() as IStaffPost
  // Posts not migrated yet still carry the review themselves
  return { ...post, review: reviewSnap.exists ? reviewSnap.data() as IPostReview : post.review }
}

/** Updates the post and stores `review` in its staff-only document, or removes it when undefined. */
export function updatePostWorkflow(tx: Transaction, ref: DocumentReference, changes: UpdateData<IStaffPost>, review: IPostReview | undefined): void {
  tx.update(ref, { ...changes, review: FieldValue.delete() })
  if (review)
    tx.set(reviewRef(ref), review)
  else
    tx.delete(reviewRef(ref))
}

export function assertStatus(current: PostStatus, allowed: PostStatus[], action: string): void {
  if (!allowed.includes(current))
    throw createError({ statusCode: 409, statusMessage: `Cannot ${action} a post that is ${current}` })
}

/** Queues an event write on the transaction; history is server-written so it can't be forged. */
export function addPostEvent(tx: Transaction, ref: DocumentReference, event: Omit<IPostEvent, 'id' | 'at'>, at: Timestamp): void {
  const data = Object.fromEntries(Object.entries({ ...event, at }).filter(([, value]) => value !== undefined))
  tx.create(ref.collection('events').doc(), data)
}

/** Unix ms of a stored date, or null when it isn't one. */
export function timestampToMillis(value: unknown): number | null {
  if (value instanceof Timestamp)
    return value.toMillis()
  return typeof value === 'number' ? value : null
}

/** The history entry the admin receives. */
export function toPostEvent(id: string, data: IPostEvent): IPostEvent {
  return {
    id,
    type: data.type,
    from: data.from,
    to: data.to,
    note: data.note,
    reasons: data.reasons,
    actor: { uid: data.actor?.uid ?? '', name: data.actor?.name ?? '' },
    at: timestampToMillis(data.at)
  }
}

/** Plain JSON for a review map (Timestamps become Unix ms). */
function serializeReview(review: IPostReview | undefined | null): IPostReview | null {
  if (!review)
    return null
  const toMs = (value: unknown) => (value instanceof Timestamp ? value.toMillis() : value)
  return { ...review, submittedAt: toMs(review.submittedAt) as number, ...(review.requestedAt ? { requestedAt: toMs(review.requestedAt) as number } : {}) }
}

export function workflowResponse(slug: string, post: Partial<IStaffPost>): IWorkflowResponse {
  const publishAt = post.publishAt instanceof Timestamp ? post.publishAt.toMillis() : null
  return {
    ok: true,
    slug,
    status: resolvePostStatus({ status: post.status, isPublished: post.isPublished === true }),
    isPublished: post.isPublished === true,
    publishAt,
    review: serializeReview(post.review)
  }
}

/** Trimmed note capped at `max`; `required` turns an empty note into a 400. */
export function readNote(value: unknown, max: number, required = false): string | undefined {
  const note = typeof value === 'string' ? value.trim() : ''
  if (required && !note)
    throw createError({ statusCode: 400, statusMessage: 'A note is required' })
  if (note.length > max)
    throw createError({ statusCode: 400, statusMessage: `Note must be ${max} characters or fewer` })
  return note || undefined
}

/**
 * Submit (or resubmit after changes) for review: draft | changes | published → review. Shared by
 * the admin route and the MCP tool; `guard` runs on the post inside the transaction and throws to
 * refuse (the MCP tool uses it to keep agents away from live posts and other people's drafts).
 */
export async function submitPostForReview(db: Firestore, slug: string, actor: IPostActor, note?: string, guard?: (post: IStaffPost) => void): Promise<IWorkflowResponse> {
  const ref = postRef(db, slug)

  return db.runTransaction(async (tx) => {
    const post = await readPostInTransaction(tx, ref)
    guard?.(post)
    const from = resolvePostStatus(post)
    if (!canSubmitForReview(from))
      throw createError({ statusCode: 409, statusMessage: `Cannot submit a post that is ${from}` })

    const isResubmit = from === 'changes'
    const now = Timestamp.now()
    const review: IPostReview = {
      round: isResubmit ? (post.review?.round ?? 1) + 1 : 1,
      submittedAt: now,
      submittedBy: actor,
      ...(note ? { note } : {})
    }

    updatePostWorkflow(tx, ref, { status: 'review', updatedAt: now }, review)
    addPostEvent(tx, ref, { type: isResubmit ? 'resubmitted' : 'submitted', from, to: 'review', note, actor }, now)

    return workflowResponse(slug, { ...post, status: 'review', review })
  })
}
