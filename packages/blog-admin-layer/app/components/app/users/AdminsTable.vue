<script setup lang="ts">
import type { AdminRole, IAdmin } from '#admin/shared/models/admin'

/** Interfaces */
interface IProps {
  users?: IAdmin[] | null
  isLoading?: boolean | null
  caption?: string
  noMatchesHint?: string | null
  currentUserId?: string | null
}
interface IEmits {
  reload: []
  setRole: [IAdmin, AdminRole]
  deleteUser: [IAdmin]
}

/** Props */
const props = withDefaults(defineProps<IProps>(), {
  users: null,
  isLoading: null,
  caption: undefined,
  noMatchesHint: null,
  currentUserId: null
})

/** Emit */
const emit = defineEmits<IEmits>()

/** Data */
const tableColumns = useTableColumns([
  { key: 'uuid', label: 'UUID', hidden: true },
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'role', label: 'Role' },
  { key: 'createdAt', label: 'Created At' },
  ACTIONS_COLUMN
], ['name', 'role'])

/** Composables */
const { isMobile } = useAppBreakpoints()

/** Computed */
const tableItems = computed(() => {
  if (!props.users) {
    return []
  }
  return props.users.map((item) => {
    const role: AdminRole = item.role ?? (item.isAdmin ? 'admin' : 'editor')
    return {
      uuid: item.id,
      name: item.displayName ?? item.name,
      email: item.email,
      role,
      isAdmin: role === 'admin',
      createdAt: item.createdAt,
      original: item
    }
  })
})
const isActionsDisabled = computed<boolean>(() => Boolean(props.isLoading))

/** Methods */
function isCurrentUser(userId: string | null | undefined): boolean {
  if (!userId || !props.currentUserId) {
    return false
  }
  return userId === props.currentUserId
}
</script>

<template>
  <UiDatatable
    :columns="tableColumns"
    :items="tableItems"
    :is-loading="!!props.isLoading"
    variant="transparent"
    sortable column-manager
    :caption="props.caption"
    :empty-state-title="props.noMatchesHint ? 'No users match' : 'No users found'"
    :empty-state-subtitle="props.noMatchesHint ?? 'When admins are added, they will appear here.'"
    class="d-grid"
    :toolbar-button="{ variant: 'text' }"
  >
    <template #controls>
      <slot name="controls" />
    </template>
    <template #cell-uuid="{ item }">
      <span class="text-muted">{{ item.uuid }}</span>
    </template>
    <template #cell-name="{ item }">
      <AppTableCell
        :title="item.name || '-'"
        is-strong
      >
        <template #media>
          <UiAvatar
            :initials="getInitials(item.name)"
            :color="item.isAdmin ? 'info' : 'neutral'"
            variant="tonal"
            class="mx-0"
          />
        </template>
      </AppTableCell>
    </template>
    <template #cell-email="{ item }">
      <span class="text-muted">{{ item.email || '-' }}</span>
    </template>
    <template #cell-role="{ item }">
      <AppTableLabel
        :text="item.isAdmin ? 'Admin' : 'Editor'"
        :icon="item.isAdmin ? '&#xef3d;' : '&#xe3c9;'"
        :icon-class="item.isAdmin ? 'text-info' : 'text-muted'"
      />
    </template>
    <template #cell-createdAt="{ item }">
      <AppTableDate :date="item.createdAt" />
    </template>
    <template #cell-actions="{ item }">
      <UiButtonMenu
        :id="`user-${item.uuid}-actions`"
        variant="text"
        icon
        rounded
        placement="bottom-end"
        :tooltip-text="`${item.name || 'User'} actions`"
        :is-mobile="isMobile"
        :disabled="isActionsDisabled"
        :aria-label="`${item.name || 'User'} actions`"
      >
        <template #icon>
          <UiIconMaterial icon-code="&#xe5d4;" />
        </template>
        <template #menu>
          <UiButtonMenuItem
            v-if="!item.isAdmin"
            icon="&#xef3d;"
            item-text="Set as admin"
            :disabled="isCurrentUser(item.uuid)"
            @click="emit('setRole', item.original, 'admin')"
          />
          <UiButtonMenuItem
            v-else
            icon="&#xe3c9;"
            item-text="Set as editor"
            :disabled="isCurrentUser(item.uuid)"
            @click="emit('setRole', item.original, 'editor')"
          />
          <UiButtonMenuDivider />
          <UiButtonMenuItem
            icon="&#xe872;"
            item-text="Delete user"
            is-destructive
            :disabled="isCurrentUser(item.uuid)"
            @click="emit('deleteUser', item.original)"
          />
        </template>
      </UiButtonMenu>
    </template>
  </UiDatatable>
</template>
