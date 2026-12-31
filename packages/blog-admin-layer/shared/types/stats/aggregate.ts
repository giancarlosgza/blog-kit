interface StatValue {
  value: number | null
  change: number | null
}

export interface AggregateStats {
  /** Percentage. */
  bounce_rate: StatValue
  pageviews: StatValue
  /** Seconds. */
  visit_duration: StatValue
  visitors: StatValue
  visits: StatValue
}

export interface AggregateQueryResponse {
  results: AggregateStats
}
