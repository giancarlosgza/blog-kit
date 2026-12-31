import { describe, expect, it } from 'vitest'
import { getNextStatusLabel } from '#admin/app/utils/ai-status'

const steps = ['Start', 'Name', 'Tags', 'Working']

describe('getNextStatusLabel', () => {
  it('goes through the messages and starts over', () => {
    expect(getNextStatusLabel('Start', steps)).toBe('Name')
    expect(getNextStatusLabel('Working', steps)).toBe('Start')
  })

  it('moves on from a finished step without repeating the earlier ones', () => {
    expect(getNextStatusLabel('Name', ['Start', 'Tags', 'Working'], steps)).toBe('Tags')
    expect(getNextStatusLabel('Tags', ['Start', 'Name', 'Working'], steps)).toBe('Working')
  })

  it('keeps a single message and falls back to the first one', () => {
    expect(getNextStatusLabel('Start', ['Start'])).toBe('Start')
    expect(getNextStatusLabel('Gone', steps)).toBe('Start')
    expect(getNextStatusLabel('Start', [])).toBe('Start')
  })
})
