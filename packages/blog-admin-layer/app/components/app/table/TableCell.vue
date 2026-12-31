<script setup lang="ts">
/** Interfaces */
interface ITableCellProps {
  title?: string
  subtitle?: string | null
  to?: string | null
  isStrong?: boolean
}

/** Props */
const props = withDefaults(defineProps<ITableCellProps>(), {
  title: '',
  subtitle: null,
  to: null,
  isStrong: false
})
</script>

<template>
  <span class="table-cell">
    <!-- Media -->
    <slot name="media" />
    <span class="table-cell-text">
      <!-- Title -->
      <span
        class="table-cell-title"
        :class="{ 'fw-500': props.isStrong }"
      >
        <NuxtLink
          v-if="props.to"
          :to="props.to"
          class="table-cell-link undecorated"
        >
          {{ props.title }}
        </NuxtLink>
        <slot
          v-else
          name="title"
        >
          {{ props.title }}
        </slot>
      </span>

      <!-- Subtitle -->
      <span
        v-if="props.subtitle || $slots.subtitle"
        class="table-cell-subtitle"
      >
        <slot name="subtitle">
          {{ props.subtitle }}
        </slot>
      </span>
    </span>
  </span>
</template>
