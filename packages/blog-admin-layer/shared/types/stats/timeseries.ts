export interface TimeseriesStats {
  date?: string | null
  visitors?: number | null
}

export interface TimeseriesQueryResponse {
  results: TimeseriesStats[]
}
