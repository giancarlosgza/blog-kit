<script setup lang="ts">
import type { DeltaTone } from '#admin/shared/utils/post-analytics'
import { deltaTone, formatDelta } from '#admin/shared/utils/post-analytics'

/** Interfaces */
interface IProps {
  label: string
  value?: string | number | null
  iconCode: string
  color?: 'secondary' | 'neutral' | 'success' | 'warning' | 'danger' | 'info'
  change?: number | null
  isLowerBetter?: boolean
  note?: string | null
  isLoading?: boolean | null
}

/** Props */
const props = withDefaults(defineProps<IProps>(), {
  value: null,
  color: 'neutral',
  change: null,
  isLowerBetter: false,
  note: null,
  isLoading: false
})

/** Constants */
const RISING_ICON = '&#xe8e5;'
const FALLING_ICON = '&#xe8e3;'
const FLAT_ICON = '&#xe8e4;'

/** Computed */
const delta = computed<string>(() => formatDelta(props.change))
const tone = computed<DeltaTone>(() => delta.value === '0%'
  ? 'neutral'
  : deltaTone(props.change, props.isLowerBetter))
const deltaIcon = computed<string>(() => {
  if (tone.value === 'neutral')
    return FLAT_ICON
  return Number(props.change) > 0
    ? RISING_ICON
    : FALLING_ICON
})
</script>

<template>
  <UiCard
    variant="pane"
    class="card-stat"
  >
    <template #body>
      <!-- Header -->
      <div class="d-flex justify-content-between align-items-center gap-2">
        <p class="fs-2xs fw-500 text-muted mb-0">
          {{ props.label }}
        </p>
        <UiIconTile
          :icon-code="props.iconCode"
          :color="props.color"
          size="2xs"
        />
      </div>

      <!-- Value -->
      <UiBaseSkeleton
        v-if="props.isLoading"
        width="60%"
        height="1.5rem"
      />
      <p
        v-else
        class="card-stat-value fs-xl fw-600 tabular-numbers mb-0"
      >
        {{ props.value ?? '—' }}
      </p>

      <!-- Note -->
      <template v-if="props.note">
        <UiBaseSkeleton
          v-if="props.isLoading"
          width="80%"
          height="1.25rem"
          class="mt-2"
        />
        <div v-else class="card-stat-note fs-3xs text-muted mt-2">
          <slot name="mark">
            <UiBadge
              v-if="delta"
              variant="tonal"
              :color="tone"
              :icon-code="deltaIcon"
              :text="delta"
            />
          </slot>
          <span>{{ props.note }}</span>
        </div>
      </template>
    </template>
  </UiCard>
</template>
