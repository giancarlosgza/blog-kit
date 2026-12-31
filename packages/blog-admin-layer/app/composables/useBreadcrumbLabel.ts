import type { MaybeRefOrGetter } from 'vue'

interface IBreadcrumbLabel {
  path: string
  label: string
}

/** Label a nested page gives its last breadcrumb item, tied to the path that set it. */
export function useBreadcrumbLabelState() {
  return useState<IBreadcrumbLabel | null>('breadcrumbLabel', () => null)
}

/** Shows the record's name as the last breadcrumb item, in place of the page's `breadcrumb` meta. */
export function useBreadcrumbLabel(label: MaybeRefOrGetter<string | null | undefined>): void {
  const state = useBreadcrumbLabelState()
  const { path } = useRoute()

  // The navbar renders before the page on the server, so an earlier write would break hydration
  onMounted(() => {
    watch(() => toValue(label), (value) => {
      state.value = value
        ? { path, label: value }
        : null
    }, { immediate: true })
  })
}
