import type { Transaction } from 'firebase-admin/firestore'
import { Timestamp } from 'firebase-admin/firestore'
import { beforeEach, describe, expect, it } from 'vitest'
import { postRef, readPostInTransaction, submitPostForReview, toPostEvent, updatePostWorkflow } from '#admin/server/utils/postWorkflow'
import { publishPostNow, schedulePost } from '#admin/server/utils/publishPost'
import { createFakeFirestore } from './helpers/fakeFirestore'

const actor = { uid: 'user-1', name: 'Ana' }
const review = { round: 1, submittedAt: 1, submittedBy: actor, note: 'Fix the intro', reasons: ['SEO'], resolved: true }

let fake: ReturnType<typeof createFakeFirestore>

function readPost(slug: string) {
  return fake.db.runTransaction((tx: Transaction) => readPostInTransaction(tx, postRef(fake.db, slug)))
}

beforeEach(() => {
  fake = createFakeFirestore({
    'posts/live': { title: 'Live', isPublished: true, status: 'changes' },
    'postReviews/live': review,
    'postDrafts/live': { contents: '<p>Next</p>' },
    'posts/legacy': { title: 'Legacy', isPublished: false, status: 'changes', review },
    'postDrafts/legacy': { contents: '<p>Legacy</p>' }
  })
})

describe('post reviews', () => {
  it('reads the review from its own document, or from a post not migrated yet', async () => {
    expect((await readPost('live')).review).toEqual(review)
    expect((await readPost('legacy')).review).toEqual(review)
  })

  it('starts the next round without leaving the old change request behind', async () => {
    const response = await submitPostForReview(fake.db, 'legacy', actor, 'Done')
    expect(response.review).toMatchObject({ round: 2, note: 'Done' })
    expect(fake.store.get('posts/legacy')).not.toHaveProperty('review')
    expect(fake.store.get('postReviews/legacy')).toMatchObject({ round: 2, note: 'Done' })
    expect(fake.store.get('postReviews/legacy')).not.toHaveProperty('reasons')
  })

  it('keeps the review while scheduled and removes it on publish', async () => {
    await schedulePost(fake.db, 'legacy', actor, { toMillis: () => 5 } as never)
    expect(fake.store.get('postReviews/legacy')).toEqual(review)
    await publishPostNow(fake.db, 'legacy', actor)
    expect(fake.store.has('postReviews/legacy')).toBe(false)
    expect(fake.store.get('posts/legacy')).toMatchObject({ isPublished: true, status: 'published' })
  })

  it('never writes the review on the post document', async () => {
    await fake.db.runTransaction(async (tx: Transaction) => updatePostWorkflow(tx, postRef(fake.db, 'live'), { status: 'review' }, { ...review, round: 3 }))
    expect(fake.store.get('posts/live')).toEqual({ title: 'Live', isPublished: true, status: 'review' })
    expect(fake.store.get('postReviews/live')).toMatchObject({ round: 3 })
  })
})

describe('toPostEvent', () => {
  it('returns only the history fields, with the date in Unix ms', () => {
    const stored = { type: 'submitted', from: 'draft', to: 'review', note: 'Ready', actor: { ...actor, email: 'x@example.test' }, at: Timestamp.fromMillis(5), internal: 'x' }
    expect(JSON.parse(JSON.stringify(toPostEvent('e1', stored as never)))).toEqual({ id: 'e1', type: 'submitted', from: 'draft', to: 'review', note: 'Ready', actor, at: 5 })
  })
})
