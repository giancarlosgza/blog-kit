import { describe, expect, it } from 'vitest'
import { barRatio, describeComparison, formatCount, formatSeriesDate, formatShare, seriesUnit, toCountryRows, toLandingRows, toPageRows, topTitle, toReferrerRows, toShareItems, toVisitorPoints } from '#admin/app/utils/stats'

describe('toVisitorPoints', () => {
  it('keeps dated entries and counts missing visitors as 0', () => {
    expect(toVisitorPoints([
      { date: '2026-12-01', visitors: 4 },
      { visitors: 9 },
      { date: '2026-12-02' }
    ] as Parameters<typeof toVisitorPoints>[0])).toEqual([
      { date: '2026-12-01', value: 4 },
      { date: '2026-12-02', value: 0 }
    ])
  })
})

describe('describeComparison', () => {
  it('names the period the change is measured against', () => {
    expect(describeComparison('30d', 8.2)).toBe('vs previous 30 days')
    expect(describeComparison('day', 0)).toBe('vs yesterday')
    expect(describeComparison('month', 3)).toBe('vs previous month')
  })

  it('says so when there is nothing to compare', () => {
    expect(describeComparison('all', null)).toBe('All time')
    expect(describeComparison('7d', null)).toBe('No earlier data')
  })
})

describe('formatShare', () => {
  it('rounds to a whole percent', () => {
    expect(formatShare(32, 128)).toBe('25%')
    expect(formatShare(128, 128)).toBe('100%')
  })

  it('keeps small counts visible and survives an empty total', () => {
    expect(formatShare(1, 2480)).toBe('<1%')
    expect(formatShare(0, 2480)).toBe('0%')
    expect(formatShare(0, 0)).toBe('0%')
  })
})

describe('formatCount', () => {
  it('writes counts in full until they get long', () => {
    expect(formatCount(12480)).toBe('12,480')
    expect(formatCount(1_290_000)).toBe('1.3M')
  })
})

describe('barRatio', () => {
  it('measures a count against the largest one', () => {
    expect(barRatio(50, 200)).toBe(0.25)
    expect(barRatio(200, 200)).toBe(1)
  })

  it('keeps small counts visible and empty ones hidden', () => {
    expect(barRatio(1, 5000)).toBe(0.02)
    expect(barRatio(0, 5000)).toBe(0)
    expect(barRatio(0, 0)).toBe(0)
  })
})

describe('ranked rows', () => {
  it('links pages to the live site', () => {
    const rows = toPageRows([
      { page: 'blog', visitors: 3 },
      { page: '/themes', visitors: null },
      { page: null, visitors: 1 }
    ], 'https://example.com/')
    expect(rows.map(row => [row.label, row.to, row.count])).toEqual([
      ['/blog', 'https://example.com/blog', 3],
      ['/themes', 'https://example.com/themes', 0],
      ['Unknown page', undefined, 1]
    ])
  })

  it('links pages of an embedded blog without repeating its base path', () => {
    const rows = toPageRows([
      { page: '/blog/dark-mode', visitors: 3 },
      { page: '/pricing', visitors: 2 }
    ], 'https://example.com/blog')
    expect(rows.map(row => row.to)).toEqual(['https://example.com/blog/dark-mode', 'https://example.com/pricing'])
  })

  it('names rows without a value', () => {
    expect(toReferrerRows([
      { referrer: null, visitors: 2 }
    ])[0]!.label).toBe('Direct / Unknown')
    expect(toCountryRows([
      { country: null, visitors: 2 }
    ])[0]!.label).toBe('Unknown country')
    expect(toLandingRows([
      { source: null, entryPage: null, visitors: 2 }
    ])[0]).toMatchObject({ label: '/', source: 'Direct / None' })
  })

  it('counts the rows in the title once there are some', () => {
    expect(topTitle(10, 'pages')).toBe('Top 10 pages')
    expect(topTitle(0, 'pages')).toBe('Top pages')
  })
})

describe('toShareItems', () => {
  it('sorts the shares and adds the rest up as Other', () => {
    const items = [5, 40, 10, 0, 30].map((count, index) => ({ name: `n${index}`, count }))
    expect(toShareItems(items, 2)).toEqual([
      { name: 'n1', count: 40 },
      { name: 'n4', count: 30 },
      { name: 'Other', count: 15 }
    ])
    expect(toShareItems(items).map(item => item.name)).toEqual(['n1', 'n4', 'n2', 'n0'])
  })
})

describe('series dates', () => {
  it('reads the time step from the labels', () => {
    expect(seriesUnit(['2026-12-19 14:00:00'])).toBe('hour')
    expect(seriesUnit(['2026-12-01', '2026-12-02'])).toBe('day')
    expect(seriesUnit(['2026-11-01', '2026-12-01'])).toBe('month')
    expect(seriesUnit(['2026-12-01'])).toBe('day')
  })

  it('formats each step', () => {
    expect(formatSeriesDate('2026-12-19 15:00:00', 'hour')).toBe('3 PM')
    expect(formatSeriesDate('2026-12-19', 'day')).toBe('Dec 19')
    expect(formatSeriesDate('2026-12-01', 'month')).toBe('Dec 2026')
    expect(formatSeriesDate('soon', 'day')).toBe('soon')
  })
})
