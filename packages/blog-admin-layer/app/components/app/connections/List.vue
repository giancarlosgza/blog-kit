<script setup lang="ts">
import type { IDialogDisplay } from '@colorffy/ui'
import type { IOAuthGrantsResponse, IOAuthGrantSummary } from '#admin/shared/models/oauth'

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
const { toDate } = useAdminDateFormat()
const { copy, copied } = useClipboard()

/** Data */
// `off`: the MCP server is disabled for this site (the API answers 404), so nothing is shown
const state = ref<'loading' | 'ready' | 'off' | 'error'>('loading')
const connectorUrl = ref<string>('')
const grants = ref<IOAuthGrantSummary[]>([])
const selected = ref<IOAuthGrantSummary | null>(null)
const isDisconnecting = ref<boolean>(false)
const error = ref<string>('')

const confirmDisconnectDialog = ref<IDialogDisplay>()
const confirmDisconnectAllDialog = ref<IDialogDisplay>()

/** Computed */
const isAll = computed<boolean>(() => scope === 'all')
const description = computed<string>(() => isAll.value
  ? 'AI apps that staff connected to this admin through its MCP server. They can read posts and create drafts; they can never publish.'
  : 'AI apps you connected to this admin. They can read posts and create drafts as you; they can never publish.')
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

/** "Oct 23, 2026" */
function formatDay(date: number | null): string {
  return toDate(date)?.toLocaleDateString('en-US', { dateStyle: 'medium' }) ?? ''
}

/** "Claude Code · claude.ai": the name the app gives itself, then the host that vouches for it. */
function grantTitle(grant: IOAuthGrantSummary): string {
  return [grant.clientName, grant.clientHost].filter(Boolean).join(' · ')
}

/** "Connected Oct 23, 2026 · Last used Oct 27, 2026", plus who connected it in the admin view. */
function grantMeta(grant: IOAuthGrantSummary): string {
  return [
    `Connected ${formatDay(grant.createdAt)}`,
    grant.lastUsedAt ? `Last used ${formatDay(grant.lastUsedAt)}` : 'Never used',
    isAll.value && grant.userName ? `By ${grant.userName}` : ''
  ].filter(Boolean).join(' · ')
}

function askDisconnect(grant: IOAuthGrantSummary) {
  selected.value = grant
  confirmDisconnectDialog.value?.showDialog()
}

async function disconnect(run: () => Promise<unknown>, dialog: IDialogDisplay | undefined) {
  if (isDisconnecting.value)
    return

  isDisconnecting.value = true
  error.value = ''
  try {
    await run()
    await load()
  } catch (err: any) {
    error.value = err?.data?.statusMessage || err?.statusMessage || 'Could not disconnect the app.'
  } finally {
    isDisconnecting.value = false
    dialog?.closeDialog()
  }
}

function disconnectSelected() {
  const id = selected.value?.id
  if (id)
    return disconnect(() => apiFetch(`/api/oauth/grants/${encodeURIComponent(id)}`, { method: 'DELETE' }), confirmDisconnectDialog.value)
}

function disconnectAll() {
  return disconnect(() => apiFetch('/api/oauth/grants', { method: 'DELETE' }), confirmDisconnectAllDialog.value)
}
</script>

<template>
  <section
    v-if="state === 'ready' || state === 'error'"
    v-bind="$attrs"
    aria-label="Connected Apps"
  >
    <UiCard variant="pane">
      <template #header>
        <UiSubheadingContent
          title="Connected Apps"
          :subtitle="description"
          as="h3"
          gutter="none"
        />
      </template>
      <template #body>
        <div class="d-grid gap-3">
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
          <UiListGroup
            v-if="isAll && connectorUrl"
            variant="flush"
          >
            <UiListItem
              title="Connector URL"
              :text="connectorUrl"
              icon="&#xe157;"
              custom-icon-wrapper-class="bg-success-container"
              custom-icon-class="text-on-success-container"
              has-actions
            >
              <template #list-action>
                <UiButton
                  variant="text"
                  size="sm"
                  :text="copied ? 'Copied' : 'Copy URL'"
                  aria-label="Copy the connector URL to add in Claude"
                  @click="copy(connectorUrl)"
                />
              </template>
            </UiListItem>
          </UiListGroup>

          <!-- Connections -->
          <UiListGroup
            v-if="grants.length"
            variant="flush"
          >
            <UiListItem
              v-for="grant in grants"
              :key="grant.id"
              :title="grantTitle(grant)"
              :text="grantMeta(grant)"
              icon="&#xf06c;"
              custom-icon-wrapper-class="bg-secondary-container"
              custom-icon-class="text-on-secondary-container"
              has-actions
            >
              <template #list-action>
                <UiBadge
                  v-if="!grant.scopes.includes('posts:write')"
                  variant="outline"
                  size="sm"
                  text="Read only"
                />
                <UiBadge
                  v-if="grant.scopes.includes('media:write')"
                  variant="outline"
                  size="sm"
                  text="Adds images"
                />
                <UiButton
                  variant="text"
                  size="sm"
                  text="Disconnect"
                  class="text-danger"
                  :aria-label="`Disconnect ${grantTitle(grant)}`"
                  @click="askDisconnect(grant)"
                />
              </template>
            </UiListItem>
          </UiListGroup>

          <p
            v-else-if="state === 'ready'"
            class="subtitle-2 text-muted mb-0"
          >
            No apps are connected.
          </p>

          <div v-if="isAll && grants.length > 1">
            <UiButton
              variant="text"
              size="sm"
              text="Disconnect all apps"
              class="text-danger"
              @click="confirmDisconnectAllDialog?.showDialog()"
            />
          </div>
        </div>
      </template>
    </UiCard>

    <UiConfirmModal
      ref="confirmDisconnectDialog"
      :title="`Disconnect ${selectedName}?`"
      :message="`${selectedName} loses access right away. It can be connected again from Claude.`"
      confirm-label="Yes, disconnect"
      loading-label="Disconnecting..."
      variant="danger"
      :is-loading="isDisconnecting"
      @confirm="disconnectSelected"
    />
    <UiConfirmModal
      ref="confirmDisconnectAllDialog"
      title="Disconnect all apps?"
      message="Every connected app loses access right away, for every staff member."
      confirm-label="Yes, disconnect all"
      loading-label="Disconnecting..."
      variant="danger"
      :is-loading="isDisconnecting"
      @confirm="disconnectAll"
    />
  </section>
</template>
