<script setup lang="ts">
/** Interfaces */
interface ITableLabelProps {
  text: string
  icon: string
  iconClass?: string
}

/** Props */
const props = withDefaults(defineProps<ITableLabelProps>(), {
  iconClass: 'text-muted'
})
</script>

<template>
  <span class="d-inline-flex align-items-center gap-1 text-nowrap">
    <UiIconMaterial
      :icon-code="props.icon"
      class="fs-xs lh-1 iw-bold"
      :class="props.iconClass"
    />
    {{ props.text }}
  </span>
</template>
