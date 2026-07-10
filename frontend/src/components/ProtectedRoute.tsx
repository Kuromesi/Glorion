import { useEffect, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '../stores/auth-store'
import { authApi } from '../api/auth'

function LoginRedirect() {
  const location = useLocation()
  useEffect(() => {
    const returnTo = location.pathname + location.search
    if (returnTo.startsWith('/') && !returnTo.startsWith('//') && returnTo !== '/login') {
      sessionStorage.setItem('auth_return', returnTo)
    }
  }, [location.pathname, location.search])
  return <Navigate to="/login" replace />
}

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const token = useAuthStore(s => s.token)
  const user = useAuthStore(s => s.user)
  const setAuth = useAuthStore(s => s.setAuth)
  const logout = useAuthStore(s => s.logout)
  const [profileError, setProfileError] = useState(false)
  const [retryAttempt, setRetryAttempt] = useState(0)

  useEffect(() => {
    if (!token || user) return
    setProfileError(false)
    authApi
      .me()
      .then(({ data }) => setAuth(data.data, token))
      .catch((error: unknown) => {
        const status = (error as { response?: { status?: number } })?.response?.status
        if (status === 401 || status === 403) {
          logout()
          return
        }
        setProfileError(true)
      })
  }, [token, user, retryAttempt, setAuth, logout])

  if (!token) return <LoginRedirect />
  if (!user && profileError) {
    return (
      <div style={{ padding: 24, color: 'var(--text-muted)' }}>
        <p>暂时无法加载用户信息</p>
        <button type="button" onClick={() => setRetryAttempt(value => value + 1)}>
          重试
        </button>
      </div>
    )
  }
  if (!user) return <div style={{ padding: 24, color: 'var(--text-muted)' }}>加载中…</div>
  return <>{children}</>
}
