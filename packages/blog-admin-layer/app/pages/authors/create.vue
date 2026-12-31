<script setup lang="ts">
import type { UiAlertToast } from '@colorffy/ui'
import type { IAuthor } from '@giancarlosgza/blog-core'
import { useToast } from '@colorffy/ui'

/** Head */
const route = useRoute()
const siteUrl = useAdminSiteUrl()

definePageMeta({
  pageTransition: {
    name: 'slide-start',
    mode: 'out-in'
  },
  pageTitle: 'Authors',
  backRoute: '/authors',
  breadcrumb: 'Create author',
  middleware: ['auth']
})
useSeoMeta({
  title: 'Create Author',
  description: 'Add a new author profile.',
  ogTitle: 'Create Author',
  ogDescription: 'Add a new author profile.',
  ogUrl: siteUrl ? `${siteUrl}${route.path}` : undefined,
  twitterTitle: 'Create Author',
  twitterDescription: 'Add a new author profile.',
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
const error = ref<Error | null>(null)
const isLoading = ref<boolean>(false)
const form = ref<IAuthor>({
  name: '',
  slug: '',
  photoURL: '',
  description: '',
  profileLink: ''
})

/** Composables */
const toast = ref<InstanceType<typeof UiAlertToast> | null>(null)
const { onToastMessage } = useToast(toast)
const { createAuthor } = useAuthors()
const { pendingFields, errors, validate } = useFormChecks(() => getAuthorFormChecks(form.value))

/** Methods */
async function onSaveForm() {
  if (isLoading.value || !validate())
    return

  isLoading.value = true
  error.value = null

  try {
    await createAuthor(form.value)

    onToastMessage('success', 'Author saved successfully')
    setTimeout(() => {
      navigateTo({ path: '/authors', query: { status: 'success' } })
    }, 1000)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to create author'
    error.value = new Error(message)
    console.log('Failed to create author:', err)
  } finally {
    isLoading.value = false
  }
}
</script>

<template>
  <div class="container">
    <!-- Header -->
    <UiHeaderContent
      title="Create author"
      view-transition-name="selected-headline"
    />

    <div class="d-grid gap-3 mb-3">
      <!-- Error -->
      <UiAlert
        v-if="error"
        type="tonal"
        variant="danger"
        size="sm"
        :message="`${error}`"
      />

      <!-- Form -->
      <form
        id="author-form"
        action="#"
        novalidate
        @submit.prevent="onSaveForm"
      >
        <AppAuthorsForm
          v-model:form="form"
          :errors="errors"
        />
      </form>
    </div>

    <!-- Save bar -->
    <AppFormSaveBar
      form-id="author-form"
      :pending-fields="pendingFields"
      :is-loading="isLoading"
    />

    <!-- Toast -->
    <UiAlertToast ref="toast" />
  </div>
</template>
