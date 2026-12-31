<script setup lang="ts">
import type { AggregateStats } from '#admin/shared/types/stats/aggregate'
import type { DateRangePeriod } from '#admin/shared/types/stats/date-range'

/** Interfaces */
interface IProps {
  stats?: AggregateStats | null
  realtime?: number | null
  period?: DateRangePeriod
  isLoading?: boolean | null
}

/** Props */
const props = withDefaults(defineProps<IProps>(), {
  stats: null,
  realtime: 0,
  period: '30d',
  isLoading: false
})

/** Composables */
const { formatCompactNumber, formatDuration } = useStatsFormat()

/** Computed */
const realtimeVisitors = computed(() => formatCompactNumber(props.realtime))
const visitors = computed(() => formatCompactNumber(props.stats?.visitors.value, { fallback: '—' }))
const pageviews = computed(() => formatCompactNumber(props.stats?.pageviews.value, { fallback: '—' }))
const bounceRate = computed(() => {
  const value = props.stats?.bounce_rate.value ?? null
  return value === null
    ? '—'
    : `${value}%`
})
const visitDuration = computed(() => formatDuration(props.stats?.visit_duration.value, { fallback: '—' }))
</script>

<template>
  <div
    v-if="props.stats"
    class="d-grid grid-repeat-cols-2 grid-repeat-cols-md-3 grid-repeat-cols-xxl-5 gap-3 mb-3"
  >
    <!-- Realtime -->
    <AppStatsStatCard
      label="Realtime visitors"
      :value="realtimeVisitors"
      icon-code="&#xea03;"
      color="success"
      note="Online now"
      :is-loading="props.isLoading"
      aria-live="polite"
    >
      <template #mark>
        <UiIconMaterial
          icon-code="&#xef4a;"
          class="fs-2xs text-success iw-bold animation-pulse-shadow"
        />
      </template>
    </AppStatsStatCard>

    <!-- Visitors -->
    <AppStatsStatCard
      label="Unique visitors"
      :value="visitors"
      icon-code="&#xe01d;"
      color="secondary"
      :change="props.stats.visitors.change"
      :note="describeComparison(props.period, props.stats.visitors.change)"
      :is-loading="props.isLoading"
    />

    <!-- Pageviews -->
    <AppStatsStatCard
      label="Total pageviews"
      :value="pageviews"
      icon-code="&#xe4fc;"
      color="warning"
      :change="props.stats.pageviews.change"
      :note="describeComparison(props.period, props.stats.pageviews.change)"
      :is-loading="props.isLoading"
    />

    <!-- Bounce rate -->
    <AppStatsStatCard
      label="Bounce rate"
      :value="bounceRate"
      icon-code="&#xe879;"
      color="danger"
      :change="props.stats.bounce_rate.change"
      is-lower-better
      :note="describeComparison(props.period, props.stats.bounce_rate.change)"
      :is-loading="props.isLoading"
    />

    <!-- Visit duration -->
    <AppStatsStatCard
      label="Visit duration"
      :value="visitDuration"
      icon-code="&#xe425;"
      color="info"
      :change="props.stats.visit_duration.change"
      :note="describeComparison(props.period, props.stats.visit_duration.change)"
      :is-loading="props.isLoading"
      class="grid-span-col-2 grid-span-col-xxl-1"
    />
  </div>
</template>
