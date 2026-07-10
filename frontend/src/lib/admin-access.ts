import type { UserProfile } from '../types/api'

/** An admin surface is reachable only by an active admin. */
export function canAccessAdmin(user: UserProfile | null): boolean {
  return !!user && user.role === 'admin' && user.status === 'active'
}
