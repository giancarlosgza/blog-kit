import type { IDatatableColumn } from '@colorffy/ui'
import type { MaybeRefOrGetter } from 'vue'
import { breakpointsBootstrapV5, useBreakpoints } from '@vueuse/core'

// Must match the server on first render or phones keep old column classes
const SERVER_WIDTH = 1024

/** Shows only the `phoneKeys` columns on phones until the user picks more. */
export function useTableColumns(columns: MaybeRefOrGetter<IDatatableColumn[]>, phoneKeys: string[]) {
  const isPhone = useBreakpoints(breakpointsBootstrapV5, { ssrWidth: SERVER_WIDTH }).smaller('md')

  return computed<IDatatableColumn[]>(() => isPhone.value
    ? toValue(columns).map(column => ({
        ...column,
        hidden: column.hidden || !phoneKeys.includes(column.key)
      }))
    : toValue(columns))
}
