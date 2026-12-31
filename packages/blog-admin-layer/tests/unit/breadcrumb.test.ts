import { describe, expect, it } from 'vitest'
import { getBreadcrumbItems } from '#admin/app/utils/breadcrumb'

const meta = {
  pageTitle: 'Gradients',
  backRoute: '/gradients',
  breadcrumb: 'Edit gradient'
}

describe('getBreadcrumbItems', () => {
  it('links the collection and ends on the record name', () => {
    expect(getBreadcrumbItems(meta, 'Sunset')).toEqual([
      { label: 'Gradients', to: '/gradients' },
      { label: 'Sunset' }
    ])
  })

  it('uses the page label until the record has a name', () => {
    expect(getBreadcrumbItems(meta)[1]).toEqual({ label: 'Edit gradient' })
    expect(getBreadcrumbItems(meta, null)[1]).toEqual({ label: 'Edit gradient' })
    expect(getBreadcrumbItems(meta, '  ')[1]).toEqual({ label: 'Edit gradient' })
  })

  it('has no trail on top-level pages', () => {
    expect(getBreadcrumbItems({ pageTitle: 'Gradients' })).toEqual([])
    expect(getBreadcrumbItems({ pageTitle: 'Gradients' }, 'Sunset')).toEqual([])
  })
})
