import { describe, it, expect } from 'vitest'
import { derivePlanTitle, PLACEHOLDER_CITY } from './agent-intent'

describe('derivePlanTitle', () => {
  it('trims surrounding whitespace', () => {
    expect(derivePlanTitle('  京都赏枫  ')).toBe('京都赏枫')
  })

  it('collapses internal whitespace/newlines to single spaces', () => {
    expect(derivePlanTitle('帮我规划\n  京都   三日')).toBe('帮我规划 京都 三日')
  })

  it('falls back to 新规划 for empty or whitespace-only input', () => {
    expect(derivePlanTitle('')).toBe('新规划')
    expect(derivePlanTitle('   \n ')).toBe('新规划')
  })

  it('caps length at 40 characters', () => {
    const long = '一'.repeat(60)
    const out = derivePlanTitle(long)
    expect(out).toHaveLength(40)
    expect(out).toBe('一'.repeat(40))
  })

  it('keeps input at or under 40 chars unchanged', () => {
    expect(derivePlanTitle('周末想去近郊两日游')).toBe('周末想去近郊两日游')
  })
})

describe('PLACEHOLDER_CITY', () => {
  it('is the exact placeholder string', () => {
    expect(PLACEHOLDER_CITY).toBe('待定')
  })
})
