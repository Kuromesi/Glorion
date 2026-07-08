import { describe, it, expect } from 'vitest'
import { shouldForceRelogin } from './client'

describe('shouldForceRelogin', () => {
  it('kicks to login when a protected page gets a 401 (expired session)', () => {
    expect(shouldForceRelogin(401, '/plans')).toBe(true)
    expect(shouldForceRelogin(401, '/explore')).toBe(true)
  })

  it('does NOT force a reload when the 401 comes from the login page itself', () => {
    // Regression: a failed login (wrong email/password) returns 401 through the
    // same client. The interceptor used to redirect to /login unconditionally,
    // reloading the page and wiping the email/password the user just typed.
    expect(shouldForceRelogin(401, '/login')).toBe(false)
  })

  it('ignores responses that are not 401', () => {
    expect(shouldForceRelogin(403, '/plans')).toBe(false)
    expect(shouldForceRelogin(500, '/plans')).toBe(false)
    expect(shouldForceRelogin(undefined, '/plans')).toBe(false)
  })
})
