<script setup lang="ts">
/** Interfaces */
interface ITableDateProps {
  date?: any
  fallback?: string
}

/** Props */
const props = withDefaults(defineProps<ITableDateProps>(), {
  date: null,
  fallback: '-'
})

/** Composables */
const { formatDate, formatDateTime } = useAdminDateFormat()
</script>

<template>
  <span
    class="table-date text-muted"
    :title="formatDateTime(props.date) || undefined"
  >
    {{ formatDate(props.date, props.fallback) }}
  </span>
</template>
