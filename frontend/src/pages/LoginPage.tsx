import { useState } from 'react'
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
  const setAuth = useAuthStore((s) => s.setAuth)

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
      navigate('/plans')
    } catch (err: any) {
      setError(err.response?.data?.error?.message || 'Operation failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ maxWidth: 400, margin: '100px auto', padding: 20 }}>
      <h1 style={{ marginBottom: 24 }}>{isRegister ? '注册' : '登录'}</h1>
      <form onSubmit={handleSubmit}>
        <input
          placeholder="邮箱"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          style={{ display: 'block', width: '100%', marginBottom: 12, padding: 10, fontSize: 16, borderRadius: 8, border: '1px solid #ddd' }}
        />
        <input
          placeholder="密码"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={6}
          style={{ display: 'block', width: '100%', marginBottom: 12, padding: 10, fontSize: 16, borderRadius: 8, border: '1px solid #ddd' }}
        />
        {isRegister && (
          <input
            placeholder="昵称"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
            style={{ display: 'block', width: '100%', marginBottom: 12, padding: 10, fontSize: 16, borderRadius: 8, border: '1px solid #ddd' }}
          />
        )}
        {error && <p style={{ color: 'red', marginBottom: 12 }}>{error}</p>}
        <button
          type="submit"
          disabled={loading}
          style={{ width: '100%', padding: 12, fontSize: 16, borderRadius: 8, border: 'none', background: '#1A5C4C', color: '#fff', cursor: 'pointer' }}
        >
          {loading ? '处理中...' : isRegister ? '注册' : '登录'}
        </button>
      </form>
      <p style={{ marginTop: 16, textAlign: 'center' }}>
        <button
          onClick={() => { setIsRegister(!isRegister); setError('') }}
          style={{ background: 'none', border: 'none', color: '#1A5C4C', cursor: 'pointer', fontSize: 14 }}
        >
          {isRegister ? '已有账号？登录' : '没有账号？注册'}
        </button>
      </p>
    </div>
  )
}
