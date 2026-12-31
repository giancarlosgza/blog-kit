<script setup lang="ts">
import { useIntervalFn } from '@vueuse/core'
import { getNextStatusLabel } from '#admin/app/utils/ai-status'

/** Interfaces */
interface IStatusProps {
  label: string | string[]
  loading?: boolean
  seconds?: number | null
  size?: 'sm' | 'lg'
}

/** Props */
const props = withDefaults(defineProps<IStatusProps>(), {
  loading: false,
  seconds: null,
  size: 'sm'
})

/** Composables */
const { formatDuration } = useStatsFormat()

/** Constants */
const LABEL_INTERVAL = 2000

/** Data */
const statusRef = useTemplateRef<HTMLElement>('status')
let shouldRestoreFocus = false

/** Computed */
const labels = computed(() => [props.label].flat())

const currentLabel = ref<string>(labels.value[0] ?? '')
const { pause, resume } = useIntervalFn(() => {
  currentLabel.value = getNextStatusLabel(currentLabel.value, labels.value)
}, LABEL_INTERVAL, { immediate: props.loading })

/** Watch */
watch(labels, (running, order) => {
  if (running.includes(currentLabel.value))
    return
  currentLabel.value = getNextStatusLabel(currentLabel.value, running, order)
  // Starts the wait over so the new message is not replaced right away
  if (props.loading)
    resume()
})
watch(() => props.loading, async (isLoading) => {
  if (isLoading) {
    currentLabel.value = labels.value[0] ?? ''
    resume()
    // The focused button is about to be removed, so keyboard users would lose their place
    shouldRestoreFocus = !!statusRef.value?.querySelector(':focus-visible')
    return
  }
  pause()
  await nextTick()
  if (shouldRestoreFocus && document.activeElement === document.body)
    statusRef.value?.querySelector('button')?.focus()
  shouldRestoreFocus = false
})
</script>

<template>
  <div
    ref="status"
    class="ai-status"
  >
    <!-- Status -->
    <p
      class="ai-status-text text-muted mb-0"
      :class="size === 'lg' ? 'fs-sm' : 'fs-3xs'"
      role="status"
    >
      <template v-if="loading">
        <AppAiDots class="me-2" />
        <!-- Screen readers only hear the first message, not every change -->
        <span class="visually-hidden">{{ labels[0] }}</span>
        <span class="text-shimmer" aria-hidden="true">{{ currentLabel }}</span>
      </template>
      <span v-else-if="seconds !== null">Thought for {{ formatDuration(seconds) }}</span>
    </p>

    <!-- Buttons -->
    <slot v-if="!loading" />
  </div>
</template>
