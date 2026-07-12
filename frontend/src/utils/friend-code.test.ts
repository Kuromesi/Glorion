import { describe, expect, it } from 'vitest'
import { parseFriendCode } from './friend-code'

describe('parseFriendCode', () => {
  it.each([
    ['https://glorion.test/friends#code=ABCD2345', 'ABCD2345'],
    ['https://glorion.test/friends?code=abcd2345', 'ABCD2345'],
    ['/friends#code=JKLMNPQR', 'JKLMNPQR'],
    ['  abcd2345  ', 'ABCD2345'],
  ])('extracts a valid friend code from %s', (value, expected) => {
    expect(parseFriendCode(value, 'https://glorion.test')).toBe(expected)
  })

  it.each([
    'https://evil.example/friends#code=ABCD2345',
    'javascript:alert(1)',
    'https://glorion.test/profile#code=ABCD2345',
    'ABCD0123',
    'TOO-SHORT',
    '',
  ])('rejects unsafe or malformed scan content: %s', value => {
    expect(parseFriendCode(value, 'https://glorion.test')).toBeNull()
  })
})
