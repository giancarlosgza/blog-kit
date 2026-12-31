import type { IDatatableColumn } from '@colorffy/ui'

/** The row menu at the end of a table, with its header kept for screen readers. */
export const ACTIONS_COLUMN: IDatatableColumn = {
  key: 'actions',
  label: 'Actions',
  hideLabel: true,
  hideable: false,
  fit: true,
  sortable: false,
  align: 'end',
  pinned: 'end'
}
