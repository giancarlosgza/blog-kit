<script setup lang="ts">
/** Interfaces */
interface IListSearchProps {
  id: string
  itemLabel: string
}

/** Props */
const props = defineProps<IListSearchProps>()

/** Models */
const search = defineModel<string>('search', { default: '' })
</script>

<template>
  <div class="list-search">
    <UiInputSearch
      :id="props.id"
      v-model="search"
      :label="`Search ${props.itemLabel}`"
      :placeholder="`Search ${props.itemLabel}`"
      size="sm"
      hide-label
    />
  </div>
</template>
