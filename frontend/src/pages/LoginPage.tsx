import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { authApi } from '../api/auth'
import { useAuthStore } from '../stores/auth-store'
import RevealText from '../components/RevealText'
import { useReveal } from '../hooks/use-reveal'
import './LoginPage.css'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [isRegister, setIsRegister] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const setAuth = useAuthStore(s => s.setAuth)
  const revealRef = useReveal<HTMLDivElement>({ immediate: true })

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
      const errorCode = err.response?.data?.error?.code as string | undefined
      const raw = (err.response?.data?.error?.message ?? '') as string
      let message = '操作失败，请重试'
      if (errorCode === 'UNAUTHORIZED') {
        message = '邮箱或密码错误'
      } else if (raw.includes('待审批')) {
        message = '账户正在等待审批，管理员批准后即可登录'
      } else if (raw.includes('已被拒绝')) {
        message = '账户注册申请已被拒绝，如有疑问请联系管理员'
      } else if (errorCode === 'FORBIDDEN') {
        message = '无权执行此操作'
      } else if (errorCode === 'CONFLICT') {
        message = '该邮箱已被注册'
      } else if (errorCode === 'RATE_LIMITED') {
        message = '操作过于频繁，请稍后再试'
      } else if (errorCode === 'VALIDATION_ERROR') {
        message = err.response?.data?.error?.message || '请检查输入信息'
      }
      setError(message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-page" ref={revealRef}>
      <main className="login-shell">
        <div className="login-brand" data-reveal style={{ '--i': 0 } as React.CSSProperties}>
          <span className="login-brand__mark" aria-hidden>
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 1.5 13.9 10 22.5 12 13.9 14 12 22.5 10.1 14 1.5 12l8.6-2z" />
            </svg>
          </span>
          <span>Glorion</span>
        </div>

        <section className="login-content">
          <h1 className="login-title" aria-label="想去哪，说一句就好。">
            <RevealText text="想去哪，" />
            <br />
            <RevealText className="login-title__accent" text="说一句就好。" start={4} />
          </h1>
          <p className="login-lead" data-reveal style={{ '--i': 2 } as React.CSSProperties}>
            和同行的人一起，把一句念头变成一段真正走得成的旅程。
          </p>

          <form className="login-form" data-reveal style={{ '--i': 3 } as React.CSSProperties} onSubmit={handleSubmit}>
            <label className="login-field" htmlFor="login-email">
              <span className="login-field__label">邮箱</span>
              <input
                id="login-email"
                className="login-field__input"
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                placeholder="name@example.com"
                autoComplete="email"
              />
            </label>

            <label className="login-field" htmlFor="login-password">
              <span className="login-field__label">密码</span>
              <input
                id="login-password"
                className="login-field__input"
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                minLength={6}
                placeholder={isRegister ? '至少 6 位' : '输入密码'}
                autoComplete={isRegister ? 'new-password' : 'current-password'}
              />
            </label>

            {isRegister ? (
              <label className="login-field" htmlFor="login-name">
                <span className="login-field__label">昵称</span>
                <input
                  id="login-name"
                  className="login-field__input"
                  type="text"
                  value={displayName}
                  onChange={e => setDisplayName(e.target.value)}
                  required
                  placeholder="旅途里怎么称呼你"
                  autoComplete="nickname"
                />
              </label>
            ) : null}

            {error ? (
              <p className="login-error" role="alert">
                {error}
              </p>
            ) : null}

            <button type="submit" className="login-btn" disabled={loading}>
              {loading ? '处理中...' : isRegister ? '注册' : '登录'}
            </button>
          </form>

          <button
            type="button"
            className="login-toggle"
            data-reveal
            style={{ '--i': 4 } as React.CSSProperties}
            onClick={() => {
              setIsRegister(!isRegister)
              setError('')
            }}
          >
            {isRegister ? (
              <>
                已有账号？<b>登录</b>
              </>
            ) : (
              <>
                还没有账号？<b>注册</b>
              </>
            )}
          </button>
        </section>

        <p className="login-footer" data-reveal style={{ '--i': 5 } as React.CSSProperties}>
          登录即表示同意 <a href="/terms">服务条款</a> 和 <a href="/privacy">隐私政策</a>
        </p>
      </main>
    </div>
  )
}
