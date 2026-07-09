import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./client', () => ({
  default: {
    get: vi.fn(),
    patch: vi.fn(),
  },
}))

import client from './client'
import { adminApi } from './admin'

describe('adminApi', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lists users with query params', async () => {
    ;(client.get as any).mockResolvedValue({ data: { data: { users: [], total: 0 } } })
    await adminApi.listUsers({ search: 'lin', limit: 20, offset: 0 })
    expect(client.get).toHaveBeenCalledWith('/admin/users', {
      params: { search: 'lin', limit: 20, offset: 0 },
    })
  })

  it('updates a user role', async () => {
    ;(client.patch as any).mockResolvedValue({ data: { data: {} } })
    await adminApi.updateUser('u1', { role: 'admin' })
    expect(client.patch).toHaveBeenCalledWith('/admin/users/u1', { role: 'admin' })
  })

  it('sets registration flag', async () => {
    ;(client.patch as any).mockResolvedValue({ data: { data: {} } })
    await adminApi.setRegistration(false)
    expect(client.patch).toHaveBeenCalledWith('/admin/settings', {
      registration_enabled: false,
    })
  })
})
