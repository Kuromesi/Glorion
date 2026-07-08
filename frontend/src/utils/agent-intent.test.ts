import { describe, it, expect } from 'vitest'
import { PLACEHOLDER_CITY } from './agent-intent'

describe('PLACEHOLDER_CITY', () => {
  it('is the exact placeholder string', () => {
    expect(PLACEHOLDER_CITY).toBe('待定')
  })
})
