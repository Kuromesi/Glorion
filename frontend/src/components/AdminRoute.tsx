import { Navigate } from 'react-router-dom'
import { useAuthStore } from '../stores/auth-store'
import { canAccessAdmin } from '../lib/admin-access'

export default function AdminRoute({ children }: { children: React.ReactNode }) {
  const token = useAuthStore(s => s.token)
  const user = useAuthStore(s => s.user)
  if (!token) return <Navigate to="/login" replace />
  // user may be briefly null right after a reload before /users/me resolves;
  // treat "not yet an admin" as no access and send them to their plans.
  if (!canAccessAdmin(user)) return <Navigate to="/plans" replace />
  return <>{children}</>
}
