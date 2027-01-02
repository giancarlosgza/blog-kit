import type { BreakdownStats } from '#admin/shared/types/stats/breakdown'
import type { CountryStats, ReferralLandingStats, ReferrerStats } from '#admin/shared/types/stats/dashboard'
import type { DateRangePeriod } from '#admin/shared/types/stats/date-range'
import type { TimeseriesStats } from '#admin/shared/types/stats/timeseries'
import type { DeltaTone } from '#admin/shared/utils/post-analytics'
import { splitBlogUrl } from '#admin/shared/utils/blog-url'

export interface RankedThumb {
  imageURL: string | null
  color: string | null
}
export interface RankedRow {
  id: string
  label: string
  count: number
  source?: string
  to?: string
  isExternal?: boolean
  thumb?: RankedThumb
  delta?: string
  tone?: DeltaTone
}
export interface SeriesPoint {
  date: string
  value: number
}
export interface ShareItem {
  name: string
  count: number
}
export type SeriesUnit = 'hour' | 'day' | 'month'

const MIN_BAR_RATIO = 0.02
const HOUR_LABEL = /^\d{4}-\d{2}-\d{2} \d{2}:/
const MONTH_LABEL = /^\d{4}-\d{2}-01$/

const COMPARED_WITH: Record<DateRangePeriod, string> = {
  'day': 'yesterday',
  '7d': 'previous 7 days',
  '28d': 'previous 28 days',
  '30d': 'previous 30 days',
  '91d': 'previous 91 days',
  'month': 'previous month',
  '6mo': 'previous 6 months',
  '12mo': 'previous 12 months',
  'year': 'previous year',
  'all': ''
}

/** The period a stat is compared with, like "vs previous 30 days". */
export function describeComparison(period: DateRangePeriod, change?: number | null): string {
  if (period === 'all')
    return 'All time'
  return change === null || change === undefined
    ? 'No earlier data'
    : `vs ${COMPARED_WITH[period]}`
}

/** A count as a percent of the total, or "<1%" when it rounds to zero. */
export function formatShare(count: number, total: number): string {
  if (!(count > 0) || !(total > 0))
    return '0%'
  const share = Math.round((count / total) * 100)
  return share === 0
    ? '<1%'
    : `${share}%`
}

/** A visitor count from the API; missing or invalid values count as 0. */
export function toCount(value: unknown): number {
  const count = Number(value ?? 0)
  return Number.isFinite(count)
    ? Math.max(0, count)
    : 0
}

/** `12,480` in full, compact from 100,000. */
export function formatCount(count: number): string {
  return count < 100_000
    ? count.toLocaleString('en-US')
    : new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(count)
}

/** Bar length from 0 to 1 against the largest count; small counts keep a visible sliver. */
export function barRatio(count: number, max: number): number {
  if (!(count > 0) || !(max > 0))
    return 0
  return Math.min(1, Math.max(MIN_BAR_RATIO, Math.round((count / max) * 1000) / 1000))
}

/** Pages ranked by visitors, each linking to the live site. Page paths already include the base path of `blogUrl`. */
export function toPageRows(stats: BreakdownStats[], blogUrl: string): RankedRow[] {
  const { origin } = splitBlogUrl(blogUrl)
  return stats.map(({ page, visitors }, index) => {
    const path = page && !page.startsWith('/')
      ? `/${page}`
      : page
    return {
      id: `page-${index}`,
      label: path || 'Unknown page',
      count: toCount(visitors),
      to: path
        ? `${origin}${path}`
        : undefined,
      isExternal: true
    }
  })
}

/** Referrers ranked by visitors. */
export function toReferrerRows(stats: ReferrerStats[]): RankedRow[] {
  return stats.map(({ referrer, visitors }, index) => ({
    id: `referrer-${index}`,
    label: referrer || 'Direct / Unknown',
    count: toCount(visitors)
  }))
}

/** Countries ranked by visitors. */
export function toCountryRows(stats: CountryStats[]): RankedRow[] {
  return stats.map(({ country, visitors }, index) => ({
    id: `country-${index}`,
    label: country || 'Unknown country',
    count: toCount(visitors)
  }))
}

/** First pages visited, with the source that sent the visitor. */
export function toLandingRows(stats: ReferralLandingStats[]): RankedRow[] {
  return stats.map(({ source, entryPage, visitors }, index) => ({
    id: `landing-${index}`,
    label: entryPage || '/',
    source: source || 'Direct / None',
    count: toCount(visitors)
  }))
}

/** The largest shares first, with everything past the limit added up as "Other". */
export function toShareItems(items: ShareItem[], limit = 5): ShareItem[] {
  const sorted = items.filter(item => item.count > 0).sort((a, b) => b.count - a.count)
  const rest = sorted.slice(limit).reduce((total, item) => total + item.count, 0)
  return rest > 0
    ? [
        ...sorted.slice(0, limit),
        { name: 'Other', count: rest }
      ]
    : sorted
}

/** Visitors over time; entries without a date are skipped. */
export function toVisitorPoints(stats: TimeseriesStats[]): SeriesPoint[] {
  return stats.flatMap(({ date, visitors }) => date
    ? [
        {
          date,
          value: toCount(visitors)
        }
      ]
    : [])
}

/** The time step of a series, read from its date labels. */
export function seriesUnit(dates: string[]): SeriesUnit {
  if (dates.some(date => HOUR_LABEL.test(date)))
    return 'hour'
  return dates.length > 1 && dates.every(date => MONTH_LABEL.test(date))
    ? 'month'
    : 'day'
}

/** `3 PM`, `Dec 19` or `Dec 2026`, depending on the time step. */
export function formatSeriesDate(date: string, unit: SeriesUnit): string {
  const time = Date.parse(unit === 'hour'
    ? `${date.replace(' ', 'T')}Z`
    : `${date}T00:00:00Z`)
  if (Number.isNaN(time))
    return date
  const options: Record<SeriesUnit, Intl.DateTimeFormatOptions> = {
    hour: { hour: 'numeric' },
    day: { month: 'short', day: 'numeric' },
    month: { month: 'short', year: 'numeric' }
  }
  return new Intl.DateTimeFormat('en-US', { ...options[unit], timeZone: 'UTC' }).format(time)
}

/** `Top 10 pages`, or `Top pages` while there is nothing to count. */
export function topTitle(count: number, noun: string): string {
  return count > 0
    ? `Top ${count} ${noun}`
    : `Top ${noun}`
}
