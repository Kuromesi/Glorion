import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuthStore } from '../stores/auth-store'
import { authApi } from '../api/auth'
import { canAccessAdmin } from '../lib/admin-access'

export default function AdminRoute({ children }: { children: React.ReactNode }) {
  const token = useAuthStore(s => s.token)
  const user = useAuthStore(s => s.user)
  const setAuth = useAuthStore(s => s.setAuth)
  const [bootstrapping, setBootstrapping] = useState(false)
  const [bootstrapFailed, setBootstrapFailed] = useState(false)

  // After a hard refresh the store has a token but user is null.
  // Refetch /users/me once so we can make an informed access decision
  // instead of immediately bouncing a real admin to /plans.
  useEffect(() => {
    if (token && !user && !bootstrapFailed) {
      setBootstrapping(true)
      authApi.me()
        .then(({ data }) => setAuth(data.data, token))
        .catch(() => setBootstrapFailed(true))
        .finally(() => setBootstrapping(false))
    }
  }, [token, user, setAuth])

  if (!token) return <Navigate to="/login" replace />

  // Rehydration failed (network error etc.) — don't spin forever.
  if (bootstrapFailed && token && !user) {
    return <Navigate to="/plans" replace />
  }

  // While rehydrating user from /users/me, show a minimal loading state
  // rather than redirecting prematurely.
  if (bootstrapping || (token && !user)) {
    return <div className="admin-page"><div className="page-loading">加载中…</div></div>
  }

  if (!canAccessAdmin(user)) return <Navigate to="/plans" replace />
  return <>{children}</>
}
