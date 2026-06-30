import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '../stores/auth-store'
import { authApi } from '../api/auth'
import { useEffect } from 'react'
import TabBar from '../components/TabBar'

export default function SettingsPage() {
  const navigate = useNavigate()
  const { user, token, setAuth, logout } = useAuthStore()

  useEffect(() => {
    if (token && !user) {
      authApi.me().then(({ data }) => setAuth(data.data, token))
    }
  }, [token, user])

  return (
    <div style={{ minHeight: '100vh', background: 'var(--paper)' }}>
      <div style={{ maxWidth: 600, margin: '0 auto', padding: '40px 24px 100px' }}>
        <h1 style={{
          fontFamily: 'var(--font-display)', fontSize: 28, fontWeight: 700,
          color: 'var(--ink)', marginBottom: 32,
        }}>我的</h1>

        {/* Profile card */}
        <div className="card" style={{ padding: 24, marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20 }}>
            <div style={{
              width: 56, height: 56, borderRadius: '50%', background: 'var(--forest)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: '#fff', fontSize: 22, fontWeight: 700,
            }}>
              {(user?.display_name || '?')[0].toUpperCase()}
            </div>
            <div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--ink)' }}>
                {user?.display_name || '加载中...'}
              </div>
              <div style={{ fontSize: 13, color: 'var(--pencil)', marginTop: 2 }}>
                {user?.email || ''}
              </div>
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--pencil)' }}>
            注册时间：{user?.created_at ? new Date(user.created_at).toLocaleDateString() : '-'}
          </div>
        </div>

        {/* Actions */}
        <div className="card" style={{ overflow: 'hidden' }}>
          <button
            onClick={() => navigate('/plans')}
            style={{
              width: '100%', padding: '16px 20px', background: 'none', border: 'none',
              borderBottom: '1px solid var(--border)', textAlign: 'left', cursor: 'pointer',
              fontSize: 15, color: 'var(--ink)', display: 'flex', justifyContent: 'space-between',
            }}
          >
            我的规划 <span style={{ color: 'var(--smoke)' }}>→</span>
          </button>
          <button
            onClick={() => navigate('/explore')}
            style={{
              width: '100%', padding: '16px 20px', background: 'none', border: 'none',
              borderBottom: '1px solid var(--border)', textAlign: 'left', cursor: 'pointer',
              fontSize: 15, color: 'var(--ink)', display: 'flex', justifyContent: 'space-between',
            }}
          >
            发现规划 <span style={{ color: 'var(--smoke)' }}>→</span>
          </button>
          <button
            onClick={() => { logout(); navigate('/login') }}
            style={{
              width: '100%', padding: '16px 20px', background: 'none', border: 'none',
              textAlign: 'left', cursor: 'pointer',
              fontSize: 15, color: 'var(--coral)',
            }}
          >
            退出登录
          </button>
        </div>
      </div>

      <TabBar />
    </div>
  )
}
