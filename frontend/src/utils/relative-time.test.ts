import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { relativeTimeLabel } from './relative-time'

const NOW = new Date('2026-07-12T12:00:00Z').getTime()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('relativeTimeLabel', () => {
  it('returns 刚刚 within the first minute', () => {
    expect(relativeTimeLabel(new Date(NOW - 30_000).toISOString())).toBe('刚刚')
  })

  it('returns minutes for under an hour', () => {
    expect(relativeTimeLabel(new Date(NOW - 5 * 60_000).toISOString())).toBe('5 分钟前')
  })

  it('returns hours for under a day', () => {
    expect(relativeTimeLabel(new Date(NOW - 3 * 60 * 60_000).toISOString())).toBe('3 小时前')
  })

  it('falls back to a local date beyond a day', () => {
    expect(relativeTimeLabel(new Date(NOW - 3 * 24 * 60 * 60_000).toISOString())).toMatch(/\d/)
  })

  it('clamps future timestamps to 刚刚 instead of negative counts', () => {
    expect(relativeTimeLabel(new Date(NOW + 60_000).toISOString())).toBe('刚刚')
  })

  it('returns the raw value when unparseable', () => {
    expect(relativeTimeLabel('not-a-date')).toBe('not-a-date')
  })
})
