import { describe, it, expect } from 'vitest'
import { greetingFor } from './greeting'

describe('greetingFor', () => {
  it('greets morning between 05:00 and 11:59', () => {
    expect(greetingFor(5)).toBe('早上好')
    expect(greetingFor(9)).toBe('早上好')
    expect(greetingFor(11)).toBe('早上好')
  })

  it('greets afternoon between 12:00 and 17:59', () => {
    expect(greetingFor(12)).toBe('下午好')
    expect(greetingFor(17)).toBe('下午好')
  })

  it('greets evening from 18:00 through 04:59', () => {
    expect(greetingFor(18)).toBe('晚上好')
    expect(greetingFor(23)).toBe('晚上好')
    expect(greetingFor(0)).toBe('晚上好')
    expect(greetingFor(4)).toBe('晚上好')
  })
})
