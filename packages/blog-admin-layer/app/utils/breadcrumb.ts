import type { IBreadcrumbItem } from '@colorffy/ui'

export interface IBreadcrumbMeta {
  pageTitle?: string
  backRoute?: string
  breadcrumb?: string
}

/** Trail for a nested page: its collection, then the record. Empty on top-level pages. */
export function getBreadcrumbItems(meta: IBreadcrumbMeta, recordLabel?: string | null): IBreadcrumbItem[] {
  const currentLabel = recordLabel?.trim() || meta.breadcrumb
  if (!meta.pageTitle || !meta.backRoute || !currentLabel)
    return []

  return [
    { label: meta.pageTitle, to: meta.backRoute },
    { label: currentLabel }
  ]
}
