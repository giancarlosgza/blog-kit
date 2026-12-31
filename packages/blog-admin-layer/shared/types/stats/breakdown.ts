export interface BreakdownStats {
  page: string | null
  visitors: number | null
}

export interface BreakdownQueryResponse {
  results: BreakdownStats[]
}
