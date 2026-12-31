import type { MaybeRefOrGetter, Ref } from 'vue'

/** Interfaces */
interface IListSearchOptions<T> {
  itemLabel: string
  hasMoreDocs?: MaybeRefOrGetter<boolean>
  toText: (item: T) => string
}

/** Search over the items a listing page has already loaded. */
export function useListSearch<T>(items: Ref<T[]>, { itemLabel, hasMoreDocs = false, toText }: IListSearchOptions<T>) {
  /** Data */
  const searchQuery = ref<string>('')

  /** Computed */
  const visibleItems = computed<T[]>(() => items.value.filter(item => matchesSearch(toText(item), searchQuery.value)))
  const caption = computed<string | undefined>(() => formatListCaption(itemLabel, visibleItems.value.length, items.value.length))
  const noMatchesHint = computed<string | null>(() => {
    if (!items.value.length || visibleItems.value.length)
      return null
    return toValue(hasMoreDocs)
      ? `Only the loaded ${itemLabel} were searched. Show more to keep looking.`
      : 'Try another search.'
  })

  return {
    searchQuery,
    visibleItems,
    caption,
    noMatchesHint
  }
}
