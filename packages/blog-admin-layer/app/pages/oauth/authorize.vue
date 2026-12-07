<script setup lang="ts">
import type { IOAuthRequestInfo } from '#admin/shared/models/oauth'
import { OAUTH_SCOPE_LABELS } from '#admin/shared/models/oauth'

/**
 * OAuth consent screen. An MCP client (Claude) sends the staff user here; the `auth` middleware
 * signs them in first (and returns to this exact URL), then they approve or deny. The request
 * lives in the query string only: the server validates it when the screen loads and again on the answer.
 */

/** Head */
const { name, blogName, organization } = useAppConfig().admin
const route = useRoute()

definePageMeta({
  layout: 'auth',
  middleware: ['auth']
})
useSeoMeta({
  title: 'Authorize access',
  description: `Authorize an app to use the ${blogName} admin.`,
  robots: 'noindex, nofollow'
})

/** Composables */
const apiFetch = useApiFetch()
const user = useCurrentUser()

/** Data */
const request = ref<IOAuthRequestInfo | null>(null)
const error = ref<string>('')
const isLoading = ref<boolean>(true)
const answering = ref<'approve' | 'deny' | null>(null)
const currentYear = new Date().getFullYear()

/** Computed */
// The app is named by the host that serves its client metadata: that part cannot be made up
const appName = computed<string>(() => request.value?.clientHost ?? 'An app')
const userLabel = computed<string>(() => user.value?.email || user.value?.displayName || 'your account')

/** Lifecycle */
onMounted(async () => {
  try {
    request.value = await apiFetch<IOAuthRequestInfo>('/api/oauth/request', { query: route.query })
  } catch (err: any) {
    error.value = err?.statusCode === 404
      ? 'Connecting apps is not enabled for this admin.'
      : err?.data?.statusMessage || err?.statusMessage || 'This authorization request is not valid.'
  } finally {
    isLoading.value = false
  }
})

/** Methods */
async function answer(approve: boolean) {
  if (answering.value)
    return

  answering.value = approve ? 'approve' : 'deny'
  error.value = ''
  try {
    const { redirectTo } = await apiFetch<{ redirectTo: string }>('/api/oauth/consent', {
      method: 'POST',
      body: { params: route.query, approve }
    })
    // Leaves the admin for the app's callback; the button stays busy until the page unloads
    await navigateTo(redirectTo, { external: true })
  } catch (err: any) {
    error.value = err?.data?.statusMessage || err?.statusMessage || 'Could not complete the request.'
    answering.value = null
  }
}
</script>

<template>
  <div class="auth-page">
    <section
      class="auth-card"
      aria-labelledby="authorize-heading"
    >
      <IncludeAppLogo
        type="icon"
        :width="48"
        :height="48"
      />
      <div class="auth-card-heading">
        <h1
          id="authorize-heading"
          class="auth-card-title"
        >
          Authorize access
        </h1>
        <p class="text-muted mb-0">
          to the {{ blogName }} admin
        </p>
      </div>

      <UiAlert
        v-if="error"
        :message="error"
        type="tonal"
        variant="danger"
        custom-class="mb-0"
        size="sm"
      />

      <div
        v-if="isLoading"
        class="skeleton skeleton-lg"
        role="status"
        aria-label="Loading the request"
      />

      <template v-else-if="request">
        <p class="mb-0">
          <strong class="text-break">{{ appName }}</strong>
          <template v-if="request.clientName">
            ({{ request.clientName }})
          </template>
          wants to use {{ name }} as <strong class="text-break">{{ userLabel }}</strong>.
        </p>

        <div>
          <p class="subtitle-2 text-muted mb-1">
            It will be able to
          </p>
          <ul class="ps-3 mb-0">
            <li
              v-for="scope in request.scopes"
              :key="scope"
            >
              {{ OAUTH_SCOPE_LABELS[scope] }}
            </li>
          </ul>
        </div>

        <p class="subtitle-2 text-muted mb-0">
          It cannot publish, schedule or delete posts, change settings or users, or change or delete existing media.
          After you approve, you are sent to <strong class="text-break">{{ request.redirectHost }}</strong>.
        </p>

        <UiAlert
          v-if="request.isLoopbackRedirect"
          type="tonal"
          variant="warning"
          custom-class="mb-0"
          size="sm"
          message="This request comes from an app running on this computer. Approve it only if you just started connecting an app here yourself."
        />

        <div class="auth-card-form">
          <UiButton
            variant="filled"
            text="Approve"
            :loading="answering === 'approve'"
            :disabled="answering !== null"
            size="lg"
            fluid
            rounded
            @click="answer(true)"
          />
          <UiButton
            variant="outline"
            text="Deny"
            :loading="answering === 'deny'"
            :disabled="answering !== null"
            size="lg"
            fluid
            rounded
            @click="answer(false)"
          />
        </div>

        <p class="caption text-muted mb-0">
          You can revoke this access at any time from your Account page.
        </p>
      </template>

      <div class="auth-card-footer">
        <span class="caption">© {{ currentYear }} {{ organization }}</span>
        <NuxtLink
          to="/"
          class="caption"
        >
          Go to the admin
        </NuxtLink>
      </div>
    </section>
  </div>
</template>
