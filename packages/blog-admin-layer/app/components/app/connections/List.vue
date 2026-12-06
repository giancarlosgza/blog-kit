<script setup lang="ts">
import type { IDialogDisplay } from '@colorffy/ui'
import type { IOAuthGrantsResponse, IOAuthGrantSummary } from '#admin/shared/models/oauth'
import { OAUTH_SCOPE_LABELS } from '#admin/shared/models/oauth'

/** Interfaces */
interface IConnectionsListProps {
  /** `own`: the signed-in user's connections. `all`: everyone's, with the connector URL (admins). */
  scope?: 'own' | 'all'
}

// The section renders nothing while the MCP server is off, so attrs are bound by hand
defineOptions({ inheritAttrs: false })

/** Props */
const { scope = 'own' } = defineProps<IConnectionsListProps>()

/** Composables */
const apiFetch = useApiFetch()
const { formatDate, formatTitleDate } = useAdminDateFormat()
const { copy, copied } = useClipboard()

/** Data */
// `off`: the MCP server is disabled for this site (the API answers 404), so nothing is shown
const state = ref<'loading' | 'ready' | 'off' | 'error'>('loading')
const connectorUrl = ref<string>('')
const grants = ref<IOAuthGrantSummary[]>([])
const selected = ref<IOAuthGrantSummary | null>(null)
const isRevoking = ref<boolean>(false)
const error = ref<string>('')

const confirmRevokeDialog = ref<IDialogDisplay>()
const confirmRevokeAllDialog = ref<IDialogDisplay>()

/** Computed */
const isAll = computed<boolean>(() => scope === 'all')
const selectedName = computed<string>(() => selected.value?.clientHost ?? 'this app')

/** Lifecycle */
onMounted(load)

/** Methods */
async function load() {
  try {
    const response = await apiFetch<IOAuthGrantsResponse>('/api/oauth/grants', { query: isAll.value ? { scope: 'all' } : {} })
    connectorUrl.value = response.connectorUrl
    grants.value = response.grants
    state.value = 'ready'
  } catch (err: any) {
    state.value = err?.statusCode === 404 ? 'off' : 'error'
  }
}

function askRevoke(grant: IOAuthGrantSummary) {
  selected.value = grant
  confirmRevokeDialog.value?.showDialog()
}

async function revoke(run: () => Promise<unknown>, dialog: IDialogDisplay | undefined) {
  if (isRevoking.value)
    return

  isRevoking.value = true
  error.value = ''
  try {
    await run()
    await load()
  } catch (err: any) {
    error.value = err?.data?.statusMessage || err?.statusMessage || 'Could not revoke the connection.'
  } finally {
    isRevoking.value = false
    dialog?.closeDialog()
  }
}

function revokeSelected() {
  const id = selected.value?.id
  if (id)
    return revoke(() => apiFetch(`/api/oauth/grants/${encodeURIComponent(id)}`, { method: 'DELETE' }), confirmRevokeDialog.value)
}

function revokeAll() {
  return revoke(() => apiFetch('/api/oauth/grants', { method: 'DELETE' }), confirmRevokeAllDialog.value)
}
</script>

<template>
  <section
    v-if="state === 'ready' || state === 'error'"
    v-bind="$attrs"
    aria-label="Connected apps"
  >
    <UiSubheadingContent
      as="h2"
      title="Connected apps"
    />

    <div class="d-grid gap-3">
      <p class="subtitle-2 text-muted mb-0">
        {{ isAll
          ? 'AI apps that staff connected to this admin through its MCP server. They can read posts and create drafts; they can never publish.'
          : 'AI apps you connected to this admin. They can read posts and create drafts as you; they can never publish.' }}
      </p>

      <UiAlert
        v-if="state === 'error'"
        type="tonal"
        variant="danger"
        size="sm"
        custom-class="mb-0"
        message="Could not load the connected apps."
      />
      <UiAlert
        v-if="error"
        type="tonal"
        variant="danger"
        size="sm"
        custom-class="mb-0"
        :message="error"
      />

      <!-- Connector URL -->
      <UiCard
        v-if="isAll && connectorUrl"
        variant="pane"
      >
        <template #body>
          <div class="d-flex justify-content-between align-items-center flex-wrap gap-3">
            <div>
              <p class="subtitle-2 text-muted mb-1">
                Connector URL
              </p>
              <p class="subtitle-1 fw-500 text-break mb-1">
                {{ connectorUrl }}
              </p>
              <p class="caption text-muted mb-0">
                In Claude, open Customize, Connectors, Add, Add custom connector and paste this URL.
              </p>
            </div>
            <UiButton
              variant="outline"
              size="sm"
              :text="copied ? 'Copied' : 'Copy URL'"
              rounded
              @click="copy(connectorUrl)"
            />
          </div>
        </template>
      </UiCard>

      <!-- Connections -->
      <UiCard
        v-for="grant in grants"
        :key="grant.id"
        variant="pane"
      >
        <template #body>
          <div class="d-flex justify-content-between align-items-start flex-wrap gap-3">
            <div class="d-grid gap-2">
              <div>
                <p class="subtitle-1 fw-500 text-break mb-0">
                  {{ grant.clientHost }}
                </p>
                <p
                  v-if="grant.clientName || (isAll && grant.userName)"
                  class="subtitle-2 text-muted mb-0"
                >
                  {{ [grant.clientName, isAll && grant.userName ? `connected by ${grant.userName}` : ''].filter(Boolean).join(', ') }}
                </p>
              </div>
              <ul class="caption text-muted ps-3 mb-0">
                <li
                  v-for="item in grant.scopes"
                  :key="item"
                >
                  {{ OAUTH_SCOPE_LABELS[item] }}
                </li>
              </ul>
              <p class="caption text-muted mb-0">
                <span :title="formatTitleDate(grant.createdAt)">Connected {{ formatDate(grant.createdAt) }}</span>
                ·
                <span :title="grant.lastUsedAt ? formatTitleDate(grant.lastUsedAt) : undefined">Last used {{ formatDate(grant.lastUsedAt, 'never') }}</span>
              </p>
            </div>
            <UiButton
              variant="outline"
              size="sm"
              text="Revoke"
              :aria-label="`Revoke access for ${grant.clientHost}`"
              rounded
              @click="askRevoke(grant)"
            />
          </div>
        </template>
      </UiCard>

      <p
        v-if="state === 'ready' && !grants.length"
        class="subtitle-2 text-muted mb-0"
      >
        No apps are connected.
      </p>

      <div v-if="isAll && grants.length > 1">
        <UiButton
          variant="text"
          size="sm"
          text="Revoke all connections"
          rounded
          @click="confirmRevokeAllDialog?.showDialog()"
        />
      </div>
    </div>

    <UiConfirmModal
      ref="confirmRevokeDialog"
      :title="`Revoke ${selectedName}?`"
      :message="`${selectedName} loses access right away. It can be connected again from Claude.`"
      confirm-label="Yes, revoke"
      loading-label="Revoking..."
      variant="danger"
      :is-loading="isRevoking"
      @confirm="revokeSelected"
    />
    <UiConfirmModal
      ref="confirmRevokeAllDialog"
      title="Revoke all connections?"
      message="Every connected app loses access right away, for every staff member."
      confirm-label="Yes, revoke all"
      loading-label="Revoking..."
      variant="danger"
      :is-loading="isRevoking"
      @confirm="revokeAll"
    />
  </section>
</template>
