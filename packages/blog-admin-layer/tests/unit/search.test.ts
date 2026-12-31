import { describe, expect, it } from 'vitest'
import { formatListCaption, matchesSearch } from '#admin/app/utils/search'

describe('matchesSearch', () => {
  it('matches everything while the query is empty', () => {
    expect(matchesSearch('Vue tips', '')).toBe(true)
    expect(matchesSearch('Vue tips', '   ')).toBe(true)
    expect(matchesSearch('Vue tips', null)).toBe(true)
  })

  it('ignores case and accents', () => {
    expect(matchesSearch('Café tones', 'CAFE')).toBe(true)
    expect(matchesSearch('Cafe tones', 'café')).toBe(true)
  })

  it('needs every word, in any order', () => {
    expect(matchesSearch('Vue tips', 'tips vue')).toBe(true)
    expect(matchesSearch('Vue tips', 'tips css')).toBe(false)
  })
})

describe('formatListCaption', () => {
  it('counts the items and compares the matches with them', () => {
    expect(formatListCaption('tags', 4, 4)).toBe('Showing 4 tags')
    expect(formatListCaption('tags', 1, 1)).toBe('Showing 1 tag')
    expect(formatListCaption('tags', 1, 4)).toBe('Showing 1 of 4 tags')
    expect(formatListCaption('posts', 1200, 1240)).toBe('Showing 1,200 of 1,240 posts')
  })

  it('has no caption when nothing shows', () => {
    expect(formatListCaption('tags', 0, 4)).toBeUndefined()
  })
})
