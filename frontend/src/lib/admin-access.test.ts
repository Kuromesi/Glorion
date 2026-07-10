import { describe, it, expect } from 'vitest'
import { canAccessAdmin } from './admin-access'
import type { UserProfile } from '../types/api'

const base: UserProfile = {
  id: '1',
  email: 'a@b.com',
  display_name: 'A',
  avatar_url: null,
  role: 'user',
  status: 'active',
  created_at: '2026-01-01T00:00:00Z',
}

describe('canAccessAdmin', () => {
  it('is false when no user', () => {
    expect(canAccessAdmin(null)).toBe(false)
  })
  it('is false for a normal user', () => {
    expect(canAccessAdmin(base)).toBe(false)
  })
  it('is false for a disabled admin', () => {
    expect(canAccessAdmin({ ...base, role: 'admin', status: 'disabled' })).toBe(false)
  })
  it('is true for an active admin', () => {
    expect(canAccessAdmin({ ...base, role: 'admin', status: 'active' })).toBe(true)
  })
})
