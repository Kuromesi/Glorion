import { describe, it, expect } from 'vitest'
import { clampBubbleX } from './bubble-styles'

describe('clampBubbleX', () => {
  const W = 250 // typical bubble width
  const C = 800 // container width

  it('centers the bubble on the pin when there is room', () => {
    const { left, caret } = clampBubbleX(400, C, W)
    expect(left).toBe(400 - W / 2) // 275
    expect(caret).toBe(W / 2) // caret at bubble center → 125
  })

  it('clamps to the left edge and keeps the caret pointing at the pin', () => {
    const { left, caret } = clampBubbleX(10, C, W)
    expect(left).toBe(8) // margin
    expect(caret).toBe(14) // caret pinned to its inset minimum
  })

  it('clamps to the right edge and keeps the caret pointing at the pin', () => {
    const { left, caret } = clampBubbleX(795, C, W)
    expect(left).toBe(C - 8 - W) // 542
    expect(caret).toBe(W - 14) // 236, caret pinned to its inset maximum
  })

  it('falls back to a centered bubble when the container is narrower than the bubble', () => {
    const narrow = 200
    const { left } = clampBubbleX(10, narrow, W)
    expect(left).toBe(narrow / 2 - W / 2) // -25, centered even though it overflows
  })
})
