<script setup lang="ts">
import type { RankedRow } from '#admin/app/utils/stats'
import { NuxtLink } from '#components'

/** Interfaces */
interface IProps {
  title: string
  unit?: string
  rows?: RankedRow[]
  isLoading?: boolean | null
  skeletonRows?: number
  isWide?: boolean
  hasThumbs?: boolean
  errorMessage?: string | null
  emptyTitle?: string
  emptySubtitle?: string
}
interface IEmits {
  retry: []
}

/** Props */
const props = withDefaults(defineProps<IProps>(), {
  unit: 'Visitors',
  rows: () => [],
  isLoading: false,
  skeletonRows: 10,
  isWide: false,
  hasThumbs: false,
  errorMessage: null,
  emptyTitle: 'No data yet',
  emptySubtitle: 'Rows show up here once people visit the site.'
})

/** Emits */
const emit = defineEmits<IEmits>()

/** Constants */
const SKELETON_NAME_WIDTHS = [
  '38%',
  '46%',
  '32%',
  '42%',
  '36%',
  '48%',
  '34%',
  '44%',
  '30%',
  '40%'
]

/** Computed */
const items = computed(() => {
  const max = Math.max(0, ...props.rows.map(row => row.count))
  return props.rows.map(row => ({
    ...row,
    countLabel: formatCount(row.count),
    style: {
      '--rank-ratio': barRatio(row.count, max)
    }
  }))
})

/** Methods */
function linkProps(row: RankedRow) {
  if (!row.to)
    return {}
  return row.isExternal
    ? {
        to: row.to,
        external: true,
        target: '_blank',
        rel: 'noopener'
      }
    : { to: row.to }
}
</script>

<template>
  <UiCard variant="pane" class="h-100">
    <template #body>
      <!-- Header -->
      <div class="stats-card-header">
        <h3 class="stats-card-title">
          {{ props.title }}
        </h3>
        <span class="fs-3xs text-muted">{{ props.unit }}</span>
      </div>

      <!-- Error -->
      <div
        v-if="props.errorMessage"
        class="d-grid gap-2"
      >
        <UiAlert
          type="tonal"
          variant="danger"
          size="sm"
          :message="props.errorMessage"
        />
        <div class="d-flex">
          <UiButton
            variant="outline"
            size="sm"
            text="Retry"
            :loading="props.isLoading ?? false"
            @click="emit('retry')"
          >
            <template #icon>
              <UiIconMaterial icon-code="&#xe5d5;" />
            </template>
          </UiButton>
        </div>
      </div>

      <!-- Loading -->
      <div
        v-else-if="props.isLoading"
        class="ranked-list"
        :class="{ 'is-wide': props.isWide }"
        role="status"
        :aria-label="`Loading ${props.title}`"
      >
        <div
          v-for="(width, index) in SKELETON_NAME_WIDTHS.slice(0, props.skeletonRows)"
          :key="`ranked-skeleton-${index}`"
          class="ranked-row is-loading"
          :style="{ '--rank-ratio': 1 / (1 + index * 0.3) }"
          aria-hidden="true"
        >
          <UiBaseSkeleton
            v-if="props.hasThumbs"
            class="ranked-row-thumb"
            width="1.875rem"
            height="1.875rem"
          />
          <span class="ranked-row-label">
            <UiBaseSkeleton
              size="sm"
              :width="width"
            />
          </span>
          <UiBaseSkeleton
            v-if="props.hasThumbs"
            size="sm"
            width="1.75rem"
          />
          <UiBaseSkeleton
            size="sm"
            width="2.25rem"
          />
        </div>
      </div>

      <!-- Empty -->
      <UiEmpty
        v-else-if="!items.length"
        :title="props.emptyTitle"
        :subtitle="props.emptySubtitle"
        icon-code="&#xe01d;"
      />

      <!-- List -->
      <ol
        v-else
        class="ranked-list"
        :class="{ 'is-wide': props.isWide }"
      >
        <li
          v-for="row in items"
          :key="row.id"
        >
          <component
            :is="row.to ? NuxtLink : 'div'"
            v-bind="linkProps(row)"
            class="ranked-row undecorated"
            :style="row.style"
          >
            <img
              v-if="row.thumb?.imageURL"
              :src="row.thumb.imageURL"
              alt=""
              class="ranked-row-thumb"
              loading="lazy"
            >
            <span
              v-else-if="row.thumb"
              class="ranked-row-thumb"
              :style="row.thumb.color ? { '--rank-thumb-color': row.thumb.color } : undefined"
            />
            <span class="ranked-row-label" :title="row.label">
              <span v-if="row.source" class="text-muted">{{ row.source }} → </span>{{ row.label }}
            </span>
            <span
              v-if="row.delta"
              class="ranked-row-delta"
              :class="`is-${row.tone}`"
            >{{ row.delta }}</span>
            <span class="ranked-row-count">{{ row.countLabel }}</span>
          </component>
        </li>
      </ol>

      <slot name="footer" />
    </template>
  </UiCard>
</template>
