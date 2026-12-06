import { REVIEW_NOTE_MAX } from '#admin/shared/utils/post-status'

/** Submit (or resubmit after changes) for review: draft | changes | published → review. */
export default defineEventHandler(async (event) => {
  const caller = await requireWorkflowCaller(event)
  const body = await readWorkflowBody<{ note: unknown }>(event)
  const note = readNote(body.note, REVIEW_NOTE_MAX)
  return submitPostForReview(workflowDb(), body.slug, caller.actor, note)
})
