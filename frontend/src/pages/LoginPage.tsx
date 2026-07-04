import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { authApi } from '../api/auth'
import { useAuthStore } from '../stores/auth-store'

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
    <div style={{ minHeight: '100vh', background: 'var(--cream)', display: 'flex', flexDirection: 'column' }}>
      {/* Hero Section */}
      <div
        style={{
          position: 'relative',
          height: '40vh',
          background: 'var(--forest)',
          display: 'flex',
          alignItems: 'flex-end',
          padding: '0 32px 32px',
          overflow: 'hidden',
        }}
      >
        <svg
          viewBox="0 0 390 340"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.12 }}
        >
          <path
            d="M-20 200Q80 160 160 180Q240 200 320 170Q400 140 440 160"
            stroke="rgba(255,255,255,.4)"
            strokeWidth="1.5"
            fill="none"
          />
          <path
            d="M-20 230Q100 190 180 210Q260 230 340 200Q420 170 460 190"
            stroke="rgba(255,255,255,.25)"
            strokeWidth="1.5"
            fill="none"
          />
          <path
            d="M-20 260Q60 230 140 250Q220 270 300 240Q380 210 440 230"
            stroke="rgba(255,255,255,.2)"
            strokeWidth="1.5"
            fill="none"
          />
          <circle cx="120" cy="140" r="3" fill="rgba(232,111,90,.5)" />
          <circle cx="260" cy="180" r="3" fill="rgba(232,111,90,.5)" />
        </svg>
        <div style={{ position: 'relative', zIndex: 1 }}>
          <h1
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: 42,
              fontWeight: 700,
              color: '#fff',
              margin: 0,
              lineHeight: 1.2,
            }}
          >
            同行
          </h1>
          <p
            style={{
              fontSize: 15,
              color: 'rgba(255,255,255,0.7)',
              margin: '8px 0 0',
            }}
          >
            和搭子一起，规划下一段旅程
          </p>
        </div>
      </div>

      {/* Form Section */}
      <div style={{ flex: 1, padding: 32, maxWidth: 420, width: '100%', margin: '0 auto' }}>
        <form onSubmit={handleSubmit}>
          <label style={{ display: 'block', fontSize: 14, fontWeight: 500, color: 'var(--ink)', marginBottom: 8 }}>
            邮箱
          </label>
          <input
            className="input-field"
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
            placeholder="输入邮箱地址"
            style={{ marginBottom: 20 }}
          />

          <label style={{ display: 'block', fontSize: 14, fontWeight: 500, color: 'var(--ink)', marginBottom: 8 }}>
            密码
          </label>
          <input
            className="input-field"
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
            minLength={6}
            placeholder="输入密码"
            style={{ marginBottom: 20 }}
          />

          {isRegister && (
            <>
              <label style={{ display: 'block', fontSize: 14, fontWeight: 500, color: 'var(--ink)', marginBottom: 8 }}>
                昵称
              </label>
              <input
                className="input-field"
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                required
                placeholder="你的昵称"
                style={{ marginBottom: 20 }}
              />
            </>
          )}

          {error && <p style={{ color: 'var(--coral)', fontSize: 14, marginBottom: 16 }}>{error}</p>}

          <button type="submit" disabled={loading} className="btn-primary" style={{ width: '100%' }}>
            {loading ? '处理中...' : isRegister ? '注册' : '登录'}
          </button>
        </form>

        <p style={{ textAlign: 'center', marginTop: 20 }}>
          <button
            onClick={() => {
              setIsRegister(!isRegister)
              setError('')
            }}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--forest)',
              cursor: 'pointer',
              fontSize: 14,
              fontWeight: 500,
            }}
          >
            {isRegister ? '已有账号？登录' : '没有账号？注册'}
          </button>
        </p>

        <p
          style={{
            textAlign: 'center',
            fontSize: 12,
            color: 'var(--pencil)',
            marginTop: 32,
          }}
        >
          登录即表示同意{' '}
          <a href="/terms" style={{ color: 'var(--forest)' }}>
            服务条款
          </a>{' '}
          和{' '}
          <a href="/privacy" style={{ color: 'var(--forest)' }}>
            隐私政策
          </a>
        </p>
      </div>
    </div>
  )
}
