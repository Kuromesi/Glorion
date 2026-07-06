import { describe, expect, it } from 'vitest'
import { hexToRgba } from './color'

describe('hexToRgba', () => {
  it('converts a 6-digit hex with alpha', () => {
    expect(hexToRgba('#7C3AED', 0.5)).toBe('rgba(124,58,237,0.5)')
  })

  it('accepts hex without a leading hash', () => {
    expect(hexToRgba('E86F5A', 1)).toBe('rgba(232,111,90,1)')
  })

  it('expands 3-digit shorthand hex', () => {
    expect(hexToRgba('#fff', 0)).toBe('rgba(255,255,255,0)')
  })
})
