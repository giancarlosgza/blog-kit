<script setup lang="ts">
import { isPostAnalyticsRange, POST_ANALYTICS_RANGES } from '#admin/shared/utils/post-analytics'

/** Composables */
const range = useAnalyticsRange()

/** Constants */
const RANGE_OPTIONS = POST_ANALYTICS_RANGES.map(value => ({ id: value, text: value.toUpperCase() }))

/** Methods */
function selectRange(value: string | string[] | null): void {
  if (isPostAnalyticsRange(value))
    range.value = value
}
</script>

<template>
  <UiChipGroup
    :options="RANGE_OPTIONS"
    :model-value="range"
    variant="outline"
    color="secondary"
    aria-label="Top posts date range"
    @update:model-value="selectRange"
  />
</template>
