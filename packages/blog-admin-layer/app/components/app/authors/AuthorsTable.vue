<script setup lang="ts">
import type { IAuthor } from '@giancarlosgza/blog-core'

/** Interfaces */
interface IProps {
  authors?: IAuthor[] | null
  isLoading?: boolean | null
  caption?: string
  noMatchesHint?: string | null
}
interface ITableItem {
  uuid?: string
  name?: string
  slug?: string
  description?: string
  photoURL?: string
  profileLink?: string
  date?: any
  original: IAuthor
}

/** Props */
const props = withDefaults(defineProps<IProps>(), {
  authors: null,
  isLoading: null,
  caption: undefined,
  noMatchesHint: null
})

/** Data */
const tableColumns = useTableColumns([
  { key: 'uuid', label: 'UUID', hidden: true },
  { key: 'name', label: 'Name' },
  { key: 'description', label: 'Description', lines: 2 },
  { key: 'slug', label: 'Slug' },
  { key: 'profile', label: 'Profile', sortable: false },
  { key: 'date', label: 'Date' },
  ACTIONS_COLUMN
], ['name'])
const path = 'authors'

/** Composables */
const { isMobile } = useAppBreakpoints()
const { blogUrl } = useBlogUrl()

/** Computed */
const tableItems = computed<ITableItem[]>(() => {
  if (!props.authors?.length) {
    return []
  }
  return props.authors.map((item: IAuthor) => ({
    uuid: item.id ?? item.uid,
    name: item.name,
    slug: item.slug,
    description: item.description,
    photoURL: item.photoURL,
    profileLink: item.profileLink,
    date: item.createdAt,
    original: item
  }))
})
const normalizedLoading = computed<boolean | undefined>(() => props.isLoading ?? undefined)

/** Methods */
function openExternal(url: string): void {
  navigateTo(url, {
    external: true,
    open: { windowFeatures: { noopener: true }, target: '_blank' }
  })
}
function handleViewAuthor(item: IAuthor): void {
  if (item.slug)
    openExternal(`${blogUrl}/authors/${item.slug}`)
}
function handleViewProfile(item: IAuthor): void {
  if (item.profileLink)
    openExternal(item.profileLink)
}
function handleEditAuthor(item: IAuthor): void {
  const id = item.id ?? item.uid
  if (id)
    navigateTo({ path: `/${path}/${id}/edit` })
}
</script>

<template>
  <UiDatatable
    :columns="tableColumns"
    :items="tableItems"
    :is-loading="normalizedLoading"
    variant="transparent"
    sortable column-manager
    :caption="props.caption"
    :empty-state-title="props.noMatchesHint ? 'No authors match' : 'No authors yet'"
    :empty-state-subtitle="props.noMatchesHint ?? 'Create your first author to attribute posts.'"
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
        :title="item.name || 'Untitled'"
        :to="`/authors/${item.uuid}/edit`"
        is-strong
      >
        <template #media>
          <UiAvatar
            :src="item.photoURL || undefined"
            :initials="getInitials(item.name)"
            color="secondary"
            variant="tonal"
            alt=""
            class="mx-0"
          />
        </template>
      </AppTableCell>
    </template>
    <template #cell-description="{ item }">
      <span class="text-muted">{{ item.description || '-' }}</span>
    </template>
    <template #cell-slug="{ item }">
      <span
        v-if="item.slug"
        class="text-link text-info"
      >
        /{{ item.slug }}
      </span>
      <span
        v-else
        class="text-muted"
      >N/A</span>
    </template>
    <template #cell-profile="{ item }">
      <span
        class="text-muted"
        :title="item.profileLink"
      >
        {{ truncateText(item.profileLink?.replace(/^https?:\/\//, ''), 32) }}
      </span>
    </template>
    <template #cell-date="{ item }">
      <AppTableDate :date="item.date" />
    </template>
    <template #cell-actions="{ item }">
      <UiButtonMenu
        :id="`author-${item.uuid}-actions`"
        variant="text"
        icon
        rounded
        placement="bottom-end"
        :tooltip-text="`${item.name || 'Author'} actions`"
        :aria-label="`${item.name || 'Author'} actions`"
        :is-mobile="isMobile"
      >
        <template #icon>
          <UiIconMaterial icon-code="&#xe5d4;" />
        </template>
        <template #menu>
          <UiButtonMenuItem
            icon="&#xe3c9;"
            item-text="Edit"
            @click="handleEditAuthor(item.original)"
          />
          <UiButtonMenuDivider />
          <UiButtonMenuItem
            icon="&#xe89e;"
            item-text="Visit on blog"
            :disabled="!item.slug"
            @click="handleViewAuthor(item.original)"
          />
          <UiButtonMenuItem
            v-if="item.profileLink"
            icon="&#xe157;"
            item-text="Visit profile"
            @click="handleViewProfile(item.original)"
          />
        </template>
      </UiButtonMenu>
    </template>
  </UiDatatable>
</template>
