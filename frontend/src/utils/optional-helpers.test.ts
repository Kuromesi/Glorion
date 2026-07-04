import { describe, expect, it } from 'vitest'
import { optionalText, optionalNumber } from './optional-helpers'

describe('optionalText', () => {
  it('returns undefined for empty / null / undefined', () => {
    expect(optionalText('')).toBeUndefined()
    expect(optionalText(null)).toBeUndefined()
    expect(optionalText(undefined)).toBeUndefined()
  })

  it('returns the string for non-empty values', () => {
    expect(optionalText('hello')).toBe('hello')
    expect(optionalText(' ')).toBe(' ') // whitespace is not empty
  })
})

describe('optionalNumber', () => {
  it('returns undefined for null / undefined', () => {
    expect(optionalNumber(null)).toBeUndefined()
    expect(optionalNumber(undefined)).toBeUndefined()
  })

  it('preserves 0 and negative numbers', () => {
    expect(optionalNumber(0)).toBe(0)
    expect(optionalNumber(-5)).toBe(-5)
    expect(optionalNumber(42)).toBe(42)
  })
})
