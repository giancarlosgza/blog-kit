import type { IRecommendationItem, IRecommendationRun, IRecommendationTurn } from '#admin/shared/models/recommendation'

/** Constants */
const RECAP_TURNS = 4
const RECAP_TEXT_LENGTH = 200
const RECAP_VERDICT_LENGTH = 100

/** Helpers */
function clip(text: string, max: number): string {
  return text.length > max
    ? `${text.slice(0, max)}…`
    : text
}
function describeItem(item: IRecommendationItem, index: number, hasDetails: boolean): string {
  const details = hasDetails
    ? [
        item.kind,
        item.when,
        item.tags.join(', ')
      ]
    : [item.kind, item.when]
  return `${index + 1}. ${[item.name, ...details].filter(Boolean).join(' | ')}`
}
function describeTurn(turn: IRecommendationTurn, hasDetails: boolean): string {
  const { summary, items, verdicts } = turn.response
  const lines = [`Editor: ${clip(turn.prompt, RECAP_TEXT_LENGTH)}`]
  if (summary)
    lines.push(`You: ${clip(summary, RECAP_TEXT_LENGTH)}`)
  if (items.length)
    lines.push(...items.map((item, index) => describeItem(item, index, hasDetails)))
  else
    lines.push(...verdicts.map(verdict => `- ${clip(verdict.text, RECAP_VERDICT_LENGTH)}`))
  return lines.join('\n')
}

/** Every message of a chat, oldest first. The run itself is the first one. */
export function getRecommendationTurns(run: IRecommendationRun | null): IRecommendationTurn[] {
  if (!run)
    return []
  const { kind, prompt, model, response, createdAt } = run
  return [
    {
      kind,
      prompt,
      model,
      response,
      createdAt
    },
    ...(run.turns ?? [])
  ]
}

/** Newest message with months or verdicts, from the first chat that has one. */
export function findRecommendationTurn(runs: (IRecommendationRun | null)[], field: 'months' | 'verdicts'): IRecommendationTurn | null {
  for (const run of runs) {
    const turn = getRecommendationTurns(run).findLast(item => item.response[field].length)
    if (turn)
      return turn
  }
  return null
}

/** Last messages of a chat for the next prompt. Drops the oldest ones when they don't fit. */
export function buildRecommendationRecap(turns: IRecommendationTurn[], maxLength: number): string {
  const limit = Math.max(0, maxLength)
  const recent = turns.slice(-RECAP_TURNS).reverse()
  const latestList = recent.find(turn => turn.response.items.length)
  let recap = ''
  for (const [index, turn] of recent.entries()) {
    const text = describeTurn(turn, turn === latestList)
    if (index === 0) {
      recap = text.slice(0, limit)
      continue
    }
    const next = `${text}\n\n${recap}`
    if (next.length > limit)
      break
    recap = next
  }
  return recap
}
