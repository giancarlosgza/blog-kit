<script setup lang="ts">
import type { ITag } from '@giancarlosgza/blog-core'

/** Interfaces */
interface IProps {
  tags?: ITag[] | null
  isLoading?: boolean | null
  caption?: string
  noMatchesHint?: string | null
}
interface ITableItem {
  uuid?: string
  name?: string
  slug?: string
  count?: number
  date?: any
  original: ITag
}

/** Props */
const props = withDefaults(defineProps<IProps>(), {
  tags: null,
  isLoading: null,
  caption: undefined,
  noMatchesHint: null
})

/** Emit */
const emit = defineEmits<{
  edit: [tag: ITag]
  delete: [tag: ITag]
}>()

/** Data */
const tableColumns = useTableColumns([
  { key: 'uuid', label: 'UUID', hidden: true },
  { key: 'name', label: 'Name' },
  { key: 'slug', label: 'Slug' },
  { key: 'count', label: 'Posts' },
  { key: 'date', label: 'Date' },
  ACTIONS_COLUMN
], ['name', 'count'])

/** Composables */
const { isMobile } = useAppBreakpoints()
const { blogUrl } = useBlogUrl()

/** Computed */
const tableItems = computed<ITableItem[]>(() => {
  if (!props.tags?.length) {
    return []
  }
  return props.tags.map((item: ITag) => ({
    uuid: item.id,
    name: item.name,
    slug: item.slug,
    count: item.count ?? 0,
    date: item.createdAt,
    original: item
  }))
})
const normalizedLoading = computed<boolean | undefined>(() => props.isLoading ?? undefined)

/** Methods */
function handleViewTag(item: ITag): void {
  navigateTo(`${blogUrl}/tags/${encodeURIComponent(item.name)}`, {
    external: true,
    open: { windowFeatures: { noopener: true }, target: '_blank' }
  })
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
    :empty-state-title="props.noMatchesHint ? 'No tags match' : 'No tags yet'"
    :empty-state-subtitle="props.noMatchesHint ?? 'Create your first tag to organize posts.'"
    class="d-grid"
    :toolbar-button="{ variant: 'text' }"
    @row-click="emit('edit', $event.original)"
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
        is-strong
      >
        <template #media>
          <UiIconTile
            icon-code="&#xe892;"
            color="neutral"
            size="xs"
          />
        </template>
      </AppTableCell>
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
    <template #cell-count="{ item }">
      <AppTableLabel
        class="tabular-numbers"
        :text="`${item.count} ${item.count === 1 ? 'post' : 'posts'}`"
        icon="&#xef42;"
      />
    </template>
    <template #cell-date="{ item }">
      <AppTableDate :date="item.date" />
    </template>
    <template #cell-actions="{ item }">
      <UiButtonMenu
        :id="`tag-${item.uuid}-actions`"
        variant="text"
        icon
        rounded
        placement="bottom-end"
        :tooltip-text="`${item.name} actions`"
        :aria-label="`${item.name} actions`"
        :is-mobile="isMobile"
      >
        <template #icon>
          <UiIconMaterial icon-code="&#xe5d4;" />
        </template>
        <template #menu>
          <UiButtonMenuItem
            icon="&#xe3c9;"
            item-text="Edit"
            @click="emit('edit', item.original)"
          />
          <UiButtonMenuItem
            icon="&#xe89e;"
            item-text="Visit on blog"
            @click="handleViewTag(item.original)"
          />
          <UiButtonMenuDivider />
          <UiButtonMenuItem
            icon="&#xe872;"
            :item-text="`Delete ${item.name}`"
            is-destructive
            @click="emit('delete', item.original)"
          />
        </template>
      </UiButtonMenu>
    </template>
  </UiDatatable>
</template>
