<script setup lang="ts">
import type { ShareItem } from '#admin/app/utils/stats'

/** Interfaces */
interface IProps {
  title: string
  unit?: string
  items?: ShareItem[]
  limit?: number
  isLoading?: boolean | null
  isTall?: boolean
  emptyTitle?: string
  emptySubtitle?: string
}

/** Props */
const props = withDefaults(defineProps<IProps>(), {
  unit: 'Visitors',
  items: () => [],
  limit: 5,
  isLoading: false,
  isTall: false,
  emptyTitle: 'No data yet',
  emptySubtitle: 'Shares show up here once people visit the site.'
})

/** Computed */
const shares = computed(() => {
  const items = toShareItems(props.items, props.limit)
  const total = items.reduce((sum, item) => sum + item.count, 0)
  return items.map(item => ({
    ...item,
    countLabel: formatCount(item.count),
    share: formatShare(item.count, total)
  }))
})
</script>

<template>
  <UiCard variant="pane" class="stats-share-card h-100">
    <template #body>
      <!-- Header -->
      <div class="stats-card-header">
        <h3 class="stats-card-title">
          {{ props.title }}
        </h3>
        <span class="fs-3xs text-muted">{{ props.unit }}</span>
      </div>

      <!-- Loading -->
      <div
        v-if="props.isLoading"
        class="d-grid gap-3"
        role="status"
        :aria-label="`Loading ${props.title}`"
      >
        <UiBaseSkeleton
          variant="thumbnail"
          width="100%"
          :height="props.isTall ? '4rem' : '1.25rem'"
        />
        <UiBaseSkeleton
          v-for="index in 5"
          :key="`share-skeleton-${index}`"
          size="sm"
          :width="`${100 - index * 12}%`"
        />
      </div>

      <!-- Empty -->
      <UiEmpty
        v-else-if="!shares.length"
        :title="props.emptyTitle"
        :subtitle="props.emptySubtitle"
        icon-code="&#xe01d;"
      />

      <!-- Shares -->
      <div
        v-else
        class="share-list"
        :class="{ 'is-tall': props.isTall }"
      >
        <div class="share-list-bar" aria-hidden="true">
          <span
            v-for="item in shares"
            :key="item.name"
            :style="{ flexGrow: item.count }"
          />
        </div>
        <ul>
          <li
            v-for="item in shares"
            :key="item.name"
          >
            <span class="text-truncate">{{ item.name }}</span>
            <span class="text-muted">{{ item.countLabel }}</span>
            <span class="fw-600">{{ item.share }}</span>
          </li>
        </ul>
      </div>
    </template>
  </UiCard>
</template>
