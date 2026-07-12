import { afterEach, describe, expect, it, vi } from 'vitest'
import { randomId } from './random-id'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('randomId', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns a valid v4 UUID', () => {
    expect(randomId()).toMatch(UUID_RE)
  })

  it('returns unique values', () => {
    expect(randomId()).not.toBe(randomId())
  })

  it('uses crypto.randomUUID when available', () => {
    const stub = vi.fn(() => '11111111-1111-4111-8111-111111111111')
    vi.stubGlobal('crypto', { randomUUID: stub })
    expect(randomId()).toBe('11111111-1111-4111-8111-111111111111')
    expect(stub).toHaveBeenCalledOnce()
  })

  it('falls back to a valid UUID when crypto.randomUUID is missing (insecure context)', () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => {
      bytes.fill(0)
      return bytes
    })
    vi.stubGlobal('crypto', { getRandomValues })

    expect(randomId()).toBe('00000000-0000-4000-8000-000000000000')
    expect(getRandomValues).toHaveBeenCalledOnce()
  })

  it('falls back when crypto itself is undefined', () => {
    vi.stubGlobal('crypto', undefined)
    expect(randomId()).toMatch(UUID_RE)
  })
})
