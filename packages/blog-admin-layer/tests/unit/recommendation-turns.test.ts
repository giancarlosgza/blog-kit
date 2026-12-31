import type { IRecommendationItem, IRecommendationResponse, IRecommendationRun, IRecommendationTurn } from '#admin/shared/models/recommendation'
import { describe, expect, it } from 'vitest'
import { buildRecommendationRecap, findRecommendationTurn, getRecommendationTurns } from '#admin/app/utils/recommendation-turns'

function item(name: string): IRecommendationItem {
  return {
    kind: 'Tutorial',
    name,
    when: '2027-01-05',
    why: 'Low count',
    colors: [],
    tags: ['winter']
  }
}
function turn(prompt: string, response: Partial<IRecommendationResponse> = {}): IRecommendationTurn {
  return {
    kind: 'recommendations',
    prompt,
    model: 'demo-model',
    response: {
      summary: '',
      items: [],
      months: [],
      verdicts: [],
      gapTags: [],
      trendTags: [],
      ...response
    }
  }
}
function run(first: IRecommendationTurn, turns?: IRecommendationTurn[]): IRecommendationRun {
  return {
    ...first,
    id: 'run',
    turns,
    pinned: [],
    context: { today: '2027-01-01', months: [], source: '/tags' }
  }
}
const month = {
  name: 'January',
  range: '',
  note: '',
  themes: []
}

describe('getRecommendationTurns', () => {
  it('reads a chat saved before follow-ups as one message', () => {
    expect(getRecommendationTurns(run(turn('This month'))).map(entry => entry.prompt)).toEqual(['This month'])
  })

  it('keeps the first message before the follow-ups', () => {
    const chat = run(turn('This month'), [
      turn('Warmer'),
      turn('For February')
    ])
    expect(getRecommendationTurns(chat).map(entry => entry.prompt)).toEqual(['This month', 'Warmer', 'For February'])
  })

  it('has no messages without a chat', () => {
    expect(getRecommendationTurns(null)).toEqual([])
  })
})

describe('findRecommendationTurn', () => {
  it('uses the last answer that has the field', () => {
    const chat = run(turn('First', {
      months: [month]
    }), [
      turn('Second', {
        months: [month]
      }),
      turn('Third')
    ])
    expect(findRecommendationTurn([chat], 'months')?.prompt).toBe('Second')
  })

  it('falls back to the next chat', () => {
    const other = run(turn('Other', {
      months: [month]
    }))
    expect(findRecommendationTurn([
      null,
      run(turn('Empty')),
      other
    ], 'months')?.prompt).toBe('Other')
    expect(findRecommendationTurn([null], 'verdicts')).toBeNull()
  })
})

describe('buildRecommendationRecap', () => {
  it('numbers the ideas and gives tags only for the last list', () => {
    const recap = buildRecommendationRecap([
      turn('This month', {
        summary: 'Cold ideas',
        items: [
          item('Frost')
        ]
      }),
      turn('Warmer', {
        items: [
          item('Ember'),
          item('Clay')
        ]
      })
    ], 2000)
    expect(recap).toBe([
      'Editor: This month',
      'You: Cold ideas',
      '1. Frost | Tutorial | 2027-01-05',
      '',
      'Editor: Warmer',
      '1. Ember | Tutorial | 2027-01-05 | winter',
      '2. Clay | Tutorial | 2027-01-05 | winter'
    ].join('\n'))
  })

  it('keeps the tags of the last list after a question without ideas', () => {
    const recap = buildRecommendationRecap([
      turn('This month', {
        items: [
          item('Frost')
        ]
      }),
      turn('Why blue?', { summary: 'It is winter' })
    ], 2000)
    expect(recap).toBe('Editor: This month\n1. Frost | Tutorial | 2027-01-05 | winter\n\nEditor: Why blue?\nYou: It is winter')
  })

  it('sends the verdicts of an analysis', () => {
    expect(buildRecommendationRecap([
      turn('Analysis', {
        verdicts: [
          { tag: 'Gap', text: 'More halloween' }
        ]
      })
    ], 2000)).toBe('Editor: Analysis\n- More halloween')
  })

  it('drops the oldest messages first and never passes the limit', () => {
    const turns = ['One', 'Two', 'Three'].map(prompt => turn(prompt, {
      items: [
        item(`${prompt} idea`)
      ]
    }))
    const recap = buildRecommendationRecap(turns, 130)
    expect(recap).toContain('Editor: Three')
    expect(recap).not.toContain('Editor: One')
    expect(recap.length).toBeLessThanOrEqual(130)
    expect(buildRecommendationRecap(turns, 10)).toHaveLength(10)
    expect(buildRecommendationRecap(turns, -50)).toBe('')
  })

  it('keeps only the last four messages', () => {
    const recap = buildRecommendationRecap(['A', 'B', 'C', 'D', 'E'].map(prompt => turn(prompt)), 2000)
    expect(recap.split('\n\n')).toEqual([
      'Editor: B',
      'Editor: C',
      'Editor: D',
      'Editor: E'
    ])
  })
})
