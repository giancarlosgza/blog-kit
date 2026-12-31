<script setup lang="ts">
import type { IPost, PostStatus } from '@giancarlosgza/blog-core'
import { resolvePostStatus } from '#admin/shared/utils/post-status'

/** Interfaces */
interface IProps {
  posts?: IPost[] | null
  isLoading?: boolean | null
  caption?: string
}
interface ITableItem {
  uuid?: string
  title?: string
  shortText?: string
  author?: string
  slug?: string
  color?: string
  isPublished?: boolean
  status: PostStatus
  date?: any
  original: IPost
}

/** Props */
const props = withDefaults(defineProps<IProps>(), {
  posts: null,
  isLoading: null,
  caption: undefined
})

/** Emit */
const emit = defineEmits<{
  delete: [post: IPost]
}>()

/** Data */
const { defaultAuthor } = useAppConfig().admin
const tableColumns = useTableColumns([
  { key: 'uuid', label: 'UUID', hidden: true },
  { key: 'title', label: 'Title' },
  { key: 'description', label: 'Excerpt', lines: 2, sortable: false },
  { key: 'slug', label: 'Slug' },
  { key: 'status', label: 'Status' },
  { key: 'date', label: 'Updated' },
  ACTIONS_COLUMN
], ['title', 'status'])

/** Composables */
const { isMobile } = useAppBreakpoints()
const { blogUrl } = useBlogUrl()

/** Computed */
const tableItems = computed<ITableItem[]>(() => {
  if (!props.posts?.length) {
    return []
  }
  return props.posts.map((item: IPost) => ({
    uuid: item.id,
    title: item.title,
    shortText: item.shortText,
    author: resolveAuthorName(item, defaultAuthor),
    slug: item.slug ?? item.id,
    color: item.color,
    isPublished: item.isPublished,
    status: resolvePostStatus(item),
    date: item.updatedAt as any,
    original: item
  }))
})
const normalizedLoading = computed<boolean | undefined>(() => props.isLoading ?? undefined)

/** Methods */
function handleEditPost(item: IPost): void {
  navigateTo(`/posts/${item.id}`)
}
function handleViewPost(item: IPost): void {
  navigateTo(`${blogUrl}/${item.slug ?? item.id}`, {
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
    empty-state-title="No posts yet"
    empty-state-subtitle="Create your first post to get started."
    class="d-grid"
    :toolbar-button="{ variant: 'text' }"
  >
    <template #cell-uuid="{ item }">
      <span class="text-muted">{{ item.uuid }}</span>
    </template>
    <template #cell-title="{ item }">
      <AppTableCell
        :title="item.title || item.uuid"
        :subtitle="item.author"
        :to="`/posts/${item.uuid}`"
        is-strong
      >
        <template #media>
          <UiIconTile
            icon-code="&#xef42;"
            color="neutral"
            size="xs"
            class="bg-relative-color"
            :style="{ '--_bg-relative-base-color': item.color || '#e0e0e0', '--_bg-relative-alpha': 0.35 }"
          />
        </template>
      </AppTableCell>
    </template>
    <template #cell-description="{ item }">
      <span class="text-muted">{{ item.shortText || '-' }}</span>
    </template>
    <template #cell-slug="{ item }">
      <span class="text-link text-info">
        /{{ item.slug }}
      </span>
    </template>
    <template #cell-status="{ item }">
      <AppPostsStatusBadge :status="item.status" />
    </template>
    <template #cell-date="{ item }">
      <AppTableDate :date="item.date" />
    </template>
    <template #cell-actions="{ item }">
      <UiButtonMenu
        :id="`post-${item.uuid}-actions`"
        variant="text"
        icon
        rounded
        placement="bottom-end"
        :tooltip-text="`${item.title || 'Post'} actions`"
        :aria-label="`${item.title || 'Post'} actions`"
        :is-mobile="isMobile"
      >
        <template #icon>
          <UiIconMaterial icon-code="&#xe5d4;" />
        </template>
        <template #menu>
          <UiButtonMenuItem
            icon="&#xe3c9;"
            item-text="Edit"
            @click="handleEditPost(item.original)"
          />
          <template v-if="item.isPublished">
            <UiButtonMenuDivider />
            <UiButtonMenuItem
              icon="&#xe89e;"
              item-text="View on blog"
              @click="handleViewPost(item.original)"
            />
          </template>
          <UiButtonMenuDivider />
          <UiButtonMenuItem
            icon="&#xe872;"
            item-text="Delete"
            is-destructive
            @click="emit('delete', item.original)"
          />
        </template>
      </UiButtonMenu>
    </template>
  </UiDatatable>
</template>
