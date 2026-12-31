<script setup lang="ts">
import type { UiAlertToast } from '@colorffy/ui'
import type AppPostsHistorySheet from '#admin/app/components/app/posts/PostsHistorySheet.vue'
import type AppPostsPublishDialog from '#admin/app/components/app/posts/PostsPublishDialog.vue'
import type AppPostsRequestChangesSheet from '#admin/app/components/app/posts/PostsRequestChangesSheet.vue'
import type { AdminRole } from '#admin/shared/models/admin'
import { useToast } from '@colorffy/ui'

/** Head */
const route = useRoute()
const siteUrl = useAdminSiteUrl()

definePageMeta({
  pageTransition: {
    name: 'slide-start',
    mode: 'out-in'
  },
  pageTitle: 'Posts',
  backRoute: '/posts',
  breadcrumb: 'Edit post',
  middleware: ['auth']
})
useSeoMeta({
  title: 'Edit Post',
  description: 'Edit post title, excerpt, author, cover image, tags, series and body.',
  ogTitle: 'Edit Post',
  ogDescription: 'Edit post title, excerpt, author, cover image, tags, series and body.',
  ogUrl: siteUrl ? `${siteUrl}${route.path}` : undefined,
  twitterTitle: 'Edit Post',
  twitterDescription: 'Edit post title, excerpt, author, cover image, tags, series and body.',
  twitterCard: 'summary'
})
useHead({
  link: [
    {
      rel: 'canonical',
      href: siteUrl ? `${siteUrl}${route.path}` : route.path
    }
  ]
})

/** Data */
const slug = computed(() => route.params.slug?.toString() || '')
const publishDialog = useTemplateRef<InstanceType<typeof AppPostsPublishDialog>>('publishDialog')
const historySheet = useTemplateRef<InstanceType<typeof AppPostsHistorySheet>>('historySheet')
const requestChangesSheet = useTemplateRef<InstanceType<typeof AppPostsRequestChangesSheet>>('requestChangesSheet')

/** Composables */
const toast = ref<InstanceType<typeof UiAlertToast> | null>(null)
const { onToastMessage } = useToast(toast)
const { blogUrl } = useBlogUrl()
const adminRole = useState<AdminRole | null>('adminRole', () => null)
const currentUser = useCurrentUser()
const {
  meta,
  form,
  body,
  authors,
  tags,
  series,
  error,
  isFetching,
  isSaving,
  pendingFields,
  missingFields,
  changedCount,
  validate,
  loadPost,
  persistDraft,
  applyWorkflow,
  discardChanges
} = usePostForm(slug)
const {
  pending,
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
} = usePostActions({
  slug,
  post: meta,
  role: adminRole,
  validate,
  persistDraft,
  applyWorkflow,
  notify: onToastMessage
})

useBreadcrumbLabel(() => meta.value?.title)

/** Computed */
const isBusy = computed(() => isSaving.value || !!pending.value)

/** Lifecycle */
onMounted(() => loadPost())

/** Methods */
async function onSaveDraft() {
  if (!meta.value || isBusy.value || !validate())
    return
  try {
    await persistDraft()
    onToastMessage('success', 'Draft saved')
  } catch (err: unknown) {
    console.log('Failed to save draft:', err)
    onToastMessage('danger', err instanceof Error ? err.message : 'Failed to save.')
  }
}
async function leaveToPosts(): Promise<void> {
  const path = route.path
  await new Promise(resolve => setTimeout(resolve, 1500))
  if (route.path === path)
    await navigateTo('/posts')
}
async function onPublish() {
  if (await publish())
    await leaveToPosts()
}
function openSchedule() {
  publishDialog.value?.showDialog('schedule', toMillis(meta.value?.publishAt) || null)
}
async function onConfirmPublish(publishAt: number | null) {
  if (await publish(publishAt)) {
    publishDialog.value?.closeDialog()
    await leaveToPosts()
  }
}
function openRequestChanges() {
  requestChangesError.value = null
  requestChangesSheet.value?.showDialog()
}
async function onRequestChanges(payload: { note: string, reasons: string[] }) {
  if (await requestChanges(payload.note, payload.reasons))
    requestChangesSheet.value?.closeDialog()
}
async function openHistory() {
  historySheet.value?.showDialog()
  await loadEvents()
}
</script>

<template>
  <div class="container">
    <!-- Header -->
    <UiHeaderContent
      title="Edit post"
      view-transition-name="selected-headline"
    >
      <template #actions>
        <UiButtonGroup>
          <div class="align-self-center">
            <AppPostsStatusBadge :status="status" />
          </div>
          <UiButtonTooltip
            v-if="isPublished"
            variant="text"
            icon
            rounded
            tooltip-text="View live"
            :href="`${blogUrl}/${slug}`"
            target="_blank"
            rel="noopener"
          >
            <template #icon>
              <UiIconMaterial icon-code="&#xe89e;" />
            </template>
          </UiButtonTooltip>
          <AppPostsAiToolbar />
        </UiButtonGroup>
      </template>
    </UiHeaderContent>

    <!-- Error -->
    <UiAlert
      v-if="error"
      type="tonal"
      variant="danger"
      size="sm"
      :message="`${error}`"
      class="mb-3"
    />

    <!-- Loading -->
    <AppPostsFormSkeleton v-if="isFetching && !meta" />

    <!-- Form -->
    <form
      v-else-if="meta"
      id="post-form"
      action="#"
      novalidate
      @submit.prevent="onSaveDraft"
    >
      <AppPostsForm
        v-model:form="form"
        v-model:body="body"
        :slug="slug"
        :authors="authors"
        :tags="tags"
        :series="series"
        :is-published="isPublished"
        :is-saving="isBusy"
        :can-unpublish="isAdmin"
        @unpublish="unpublish"
      >
        <template #status>
          <AppPostsStatusCard
            :post="meta"
            :role="adminRole"
            :current-uid="currentUser?.uid ?? null"
            :pending="pending"
            :disabled="isSaving"
            @submit="submit"
            @withdraw="withdraw"
            @resolve="resolveNote"
            @publish="onPublish"
            @schedule="openSchedule"
            @request-changes="openRequestChanges"
            @cancel-schedule="cancelSchedule"
            @history="openHistory"
          />
          <AppPostsPerformanceCard
            :slug="slug"
            :is-published="isPublished"
            :published-at="meta.createdAt"
          />
        </template>
      </AppPostsForm>
    </form>

    <!-- Not found -->
    <UiEmpty
      v-else
      title="Post not found"
      subtitle="It may have been deleted or the link is wrong"
      icon-code="&#xea76;"
    />

    <!-- Save bar -->
    <AppFormSaveBar
      v-if="meta"
      form-id="post-form"
      submit-label="Save draft"
      :options-label="isAdmin ? 'Publish options' : 'Review options'"
      :pending-fields="pendingFields"
      :missing-fields="missingFields"
      :changed-count="changedCount"
      :is-loading="isSaving"
      :disabled="!!pending"
      @discard="discardChanges"
    >
      <template
        v-if="isAdmin || canSubmit"
        #options
      >
        <template v-if="isAdmin">
          <UiButtonMenuItem
            icon="&#xe2c6;"
            :item-text="publishLabel"
            @click="onPublish"
          />
          <UiButtonMenuItem
            icon="&#xe8b5;"
            :item-text="status === 'scheduled' ? 'Reschedule…' : 'Schedule…'"
            :disabled="isPublished"
            @click="openSchedule"
          />
          <template v-if="status === 'review'">
            <UiButtonMenuDivider />
            <UiButtonMenuItem
              icon="&#xe0b9;"
              item-text="Request changes"
              @click="openRequestChanges"
            />
          </template>
        </template>
        <UiButtonMenuItem
          v-else
          icon="&#xe163;"
          :item-text="submitLabel"
          @click="submit()"
        />
      </template>
    </AppFormSaveBar>

    <!-- Dialogs -->
    <AppPostsPublishDialog
      ref="publishDialog"
      :post-title="form.title || slug"
      :is-approval="status === 'review'"
      :can-schedule="!isPublished"
      :is-loading="pending === 'publish'"
      @confirm="onConfirmPublish"
    />
    <AppPostsRequestChangesSheet
      ref="requestChangesSheet"
      :post-title="form.title || slug"
      :is-loading="pending === 'request-changes'"
      :error-message="requestChangesError"
      @send="onRequestChanges"
    />
    <AppPostsHistorySheet
      ref="historySheet"
      :post-title="form.title || slug"
      :events="events"
      :is-loading="isLoadingEvents"
      :error-message="eventsError"
      :current-uid="currentUser?.uid ?? null"
    />

    <!-- Toast -->
    <UiAlertToast ref="toast" />
  </div>
</template>
