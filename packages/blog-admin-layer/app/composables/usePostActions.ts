import type { IPostEvent, IStaffPost } from '@giancarlosgza/blog-core'
import type { AdminRole } from '#admin/shared/models/admin'
import type { IPostWorkflowResponse } from './usePostWorkflow'
import { canSubmitForReview, resolvePostStatus } from '#admin/shared/utils/post-status'

interface IPostActionsOptions {
  slug: Ref<string>
  post: Ref<IStaffPost | null>
  role: Ref<AdminRole | null>
  validate: () => boolean
  persistDraft: () => Promise<void>
  applyWorkflow: (response: IPostWorkflowResponse) => void
  notify: (type: 'success' | 'danger', message: string) => void
}
interface IWorkflowStep {
  run: () => Promise<IPostWorkflowResponse>
  success: string
  failure: string
  saveFirst?: boolean
}

/** Workflow steps of the post editor. Each one reports its result and resolves `true` when it worked. */
export function usePostActions({ slug, post, role, validate, persistDraft, applyWorkflow, notify }: IPostActionsOptions) {
  /** Data */
  const events = ref<IPostEvent[]>([])
  const isLoadingEvents = ref<boolean>(false)
  const eventsError = ref<string | null>(null)
  const requestChangesError = ref<string | null>(null)

  /** Composables */
  const workflow = usePostWorkflow()
  const { refresh: refreshReviewCount } = useReviewQueueCount()

  /** Computed */
  const status = computed(() => resolvePostStatus(post.value))
  const isPublished = computed(() => !!post.value?.isPublished)
  const isAdmin = computed(() => role.value === 'admin')
  const canSubmit = computed(() => canSubmitForReview(status.value))
  const submitLabel = computed(() => (status.value === 'changes' ? 'Resubmit' : 'Submit for review'))
  const publishLabel = computed(() => {
    if (status.value === 'review')
      return 'Approve & publish'
    if (status.value === 'scheduled')
      return 'Publish now'
    return isPublished.value ? 'Republish' : 'Publish'
  })

  /** Methods */
  async function runStep({ run, success, failure, saveFirst = false }: IWorkflowStep): Promise<boolean> {
    if (saveFirst && !validate())
      return false
    try {
      if (saveFirst)
        await persistDraft()
      applyWorkflow(await run())
      notify('success', success)
      if (isAdmin.value)
        refreshReviewCount()
      return true
    } catch (err: unknown) {
      console.log('Post workflow step failed:', err)
      notify('danger', workflowErrorMessage(err, failure))
      return false
    }
  }
  function publishedMessage(): string {
    if (status.value === 'review')
      return 'Approved and published'
    return isPublished.value ? 'Republished' : 'Published'
  }
  /** Publishes now, or schedules when `publishAt` (Unix ms) is given. */
  function publish(publishAt: number | null = null): Promise<boolean> {
    return runStep({
      run: () => workflow.publish(slug.value, publishAt),
      success: publishAt ? 'Scheduled' : publishedMessage(),
      failure: publishAt ? 'Failed to schedule.' : 'Failed to publish.',
      saveFirst: true
    })
  }
  function submit(note = ''): Promise<boolean> {
    return runStep({
      run: () => workflow.submit(slug.value, note),
      success: status.value === 'changes' ? 'Resubmitted for review' : 'Submitted for review',
      failure: 'Failed to submit.',
      saveFirst: true
    })
  }
  function withdraw(): Promise<boolean> {
    return runStep({ run: () => workflow.withdraw(slug.value), success: 'Withdrawn from review', failure: 'Failed to withdraw.' })
  }
  function resolveNote(): Promise<boolean> {
    return runStep({ run: () => workflow.resolve(slug.value), success: 'Marked resolved', failure: 'Failed to update the note.' })
  }
  function unpublish(): Promise<boolean> {
    return runStep({ run: () => workflow.unpublish(slug.value), success: 'Unpublished', failure: 'Failed to unpublish.' })
  }
  function cancelSchedule(): Promise<boolean> {
    return runStep({ run: () => workflow.unpublish(slug.value), success: 'Schedule cancelled', failure: 'Failed to cancel the schedule.' })
  }
  /** Failures stay in `requestChangesError`, shown inside the sheet. */
  async function requestChanges(note: string, reasons: string[]): Promise<boolean> {
    requestChangesError.value = null
    try {
      applyWorkflow(await workflow.requestChanges(slug.value, note, reasons))
      notify('success', 'Sent back to the author')
      refreshReviewCount()
      return true
    } catch (err: unknown) {
      console.log('Request changes failed:', err)
      requestChangesError.value = workflowErrorMessage(err, 'Failed to request changes.')
      return false
    }
  }
  async function loadEvents(): Promise<void> {
    isLoadingEvents.value = true
    eventsError.value = null
    try {
      events.value = (await workflow.fetchEvents(slug.value)).events
    } catch (err: unknown) {
      console.log('Post history failed:', err)
      eventsError.value = workflowErrorMessage(err, 'Failed to load the history.')
    } finally {
      isLoadingEvents.value = false
    }
  }

  return {
    pending: workflow.pending,
    status,
    isPublished,
    isAdmin,
    canSubmit,
    submitLabel,
    publishLabel,
    events,
    isLoadingEvents,
    eventsError,
    requestChangesError,
    publish,
    submit,
    withdraw,
    resolveNote,
    unpublish,
    cancelSchedule,
    requestChanges,
    loadEvents
  }
}
