import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { authApi } from '../api/auth'
import { useAuthStore } from '../stores/auth-store'
import './LoginPage.css'

/**
 * Login / register page — aurora glass card design.
 *
 * The card floats over four animated color blobs that use the active
 * theme's `--primary`, `--accent`, `--info`, and `--primary-hover` tokens,
 * so the page is automatically theme-adaptive without extra logic.
 */
export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [isRegister, setIsRegister] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const setAuth = useAuthStore(s => s.setAuth)

  useEffect(() => {
    if (sessionStorage.getItem('auth_expired')) {
      setError('登录已过期，请重新登录')
      sessionStorage.removeItem('auth_expired')
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      if (isRegister) {
        await authApi.register({ email, password, display_name: displayName })
      }
      const { data } = await authApi.login({ email, password })
      const token = data.data.access_token
      localStorage.setItem('access_token', token)
      const { data: meData } = await authApi.me()
      setAuth(meData.data, token)
      const ret = sessionStorage.getItem('auth_return')
      if (ret && ret.startsWith('/') && !ret.startsWith('//') && ret !== '/login') {
        sessionStorage.removeItem('auth_return')
        navigate(ret, { replace: true })
      } else {
        navigate('/plans')
      }
    } catch (err: any) {
      setError(err.response?.data?.error?.message || 'Operation failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-page">
      {/* Aurora background — four animated blobs */}
      <div className="login-aurora" aria-hidden>
        <div className="login-blob login-blob--1" />
        <div className="login-blob login-blob--2" />
        <div className="login-blob login-blob--3" />
        <div className="login-blob login-blob--4" />
      </div>

      {/* Glass card */}
      <main className="login-card">
        {/* Brand mark */}
        <div className="login-mark" aria-hidden>
          <svg viewBox="0 0 48 46" fill="none">
            <path
              fill="#fff"
              d="M25.9 44.9c-.7.8-2 .4-2-.7V33.9a2.3 2.3 0 0 0-2.3-2.3H10.3c-.9 0-1.5-1-.9-1.8l7.5-10.5c1-1.5 0-3.6-1.9-3.6H1.2c-.9 0-1.5-1-.9-1.8L10 .5c.2-.3.6-.5.9-.5h28.9c.9 0 1.5 1 .9 1.8l-7.5 10.5c-1 1.5 0 3.6 1.9 3.6h11.4c.9 0 1.4 1 .9 1.8L25.9 44.9z"
            />
          </svg>
        </div>

        <h1 className="login-title">Glorion</h1>
        <p className="login-tagline">Plan, pin, and explore.</p>

        <form onSubmit={handleSubmit}>
          <div className="login-field">
            <input
              className="login-field__input"
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              placeholder=" "
              autoComplete="email"
            />
            <label className="login-field__label">邮箱</label>
          </div>

          <div className="login-field">
            <input
              className="login-field__input"
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              minLength={6}
              placeholder=" "
              autoComplete={isRegister ? 'new-password' : 'current-password'}
            />
            <label className="login-field__label">密码</label>
          </div>

          {isRegister && (
            <div className="login-field">
              <input
                className="login-field__input"
                type="text"
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                required
                placeholder=" "
                autoComplete="nickname"
              />
              <label className="login-field__label">昵称</label>
            </div>
          )}

          {error && <p className="login-error">{error}</p>}

          <button type="submit" className="login-btn" disabled={loading}>
            {loading ? '处理中...' : isRegister ? '注册' : '登录'}
          </button>
        </form>

        <button
          className="login-toggle"
          onClick={() => {
            setIsRegister(!isRegister)
            setError('')
          }}
        >
          {isRegister ? (
            <>已有账号？<b>登录</b></>
          ) : (
            <>还没有账号？<b>注册</b></>
          )}
        </button>

        <p className="login-footer">
          登录即表示同意{' '}
          <a href="/terms">服务条款</a> 和{' '}
          <a href="/privacy">隐私政策</a>
        </p>
      </main>
    </div>
  )
}
