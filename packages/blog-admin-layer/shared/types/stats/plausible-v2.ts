export interface V2QueryResultRow {
  dimensions: string[]
  metrics: number[]
}

export interface V2QueryResponse {
  results: V2QueryResultRow[]
  query: {
    site_id: string
    metrics: string[]
    date_range: [string, string]
  }
}

export interface V2AggregateResponse {
  results: V2QueryResultRow[]
  query: {
    site_id: string
    metrics: string[]
    date_range: [string, string]
  }
}
