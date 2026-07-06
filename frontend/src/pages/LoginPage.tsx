import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { authApi } from '../api/auth'
import { useAuthStore } from '../stores/auth-store'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'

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
    <div style={{ minHeight: '100vh', background: 'var(--surface)', display: 'flex', flexDirection: 'column' }}>
      {/* Hero Section */}
      <div
        style={{
          position: 'relative',
          height: '40vh',
          background: 'var(--primary)',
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
          <circle cx="120" cy="140" r="3" fill="color-mix(in srgb, var(--accent) 50%, transparent)" />
          <circle cx="260" cy="180" r="3" fill="color-mix(in srgb, var(--accent) 50%, transparent)" />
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
            Glorion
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
          <Input
            label="邮箱"
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
            placeholder="输入邮箱地址"
            style={{ marginBottom: 20 }}
          />

          <Input
            label="密码"
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
            minLength={6}
            placeholder="输入密码"
            style={{ marginBottom: 20 }}
          />

          {isRegister && (
            <Input
              label="昵称"
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              required
              placeholder="你的昵称"
              style={{ marginBottom: 20 }}
            />
          )}

          {error && <p style={{ color: 'var(--accent)', fontSize: 14, marginBottom: 16 }}>{error}</p>}

          <Button type="submit" disabled={loading} style={{ width: '100%' }}>
            {loading ? '处理中...' : isRegister ? '注册' : '登录'}
          </Button>
        </form>

        <p style={{ textAlign: 'center', marginTop: 20 }}>
          <Button
            variant="ghost"
            onClick={() => {
              setIsRegister(!isRegister)
              setError('')
            }}
          >
            {isRegister ? '已有账号？登录' : '没有账号？注册'}
          </Button>
        </p>

        <p
          style={{
            textAlign: 'center',
            fontSize: 12,
            color: 'var(--text-muted)',
            marginTop: 32,
          }}
        >
          登录即表示同意{' '}
          <a href="/terms" style={{ color: 'var(--primary)' }}>
            服务条款
          </a>{' '}
          和{' '}
          <a href="/privacy" style={{ color: 'var(--primary)' }}>
            隐私政策
          </a>
        </p>
      </div>
    </div>
  )
}
