import { useNavigate, useLocation } from 'react-router-dom'

const tabs = [
  { path: '/plans', label: '规划', icon: '📋' },
  { path: '/explore', label: '发现', icon: '🧭' },
  { path: '/settings', label: '我的', icon: '👤' },
]

export default function TabBar() {
  const navigate = useNavigate()
  const location = useLocation()

  return (
    <div style={{
      position: 'fixed', bottom: 0, left: 0, right: 0, height: 70,
      background: 'var(--cream)', borderTop: '1px solid var(--border)',
      display: 'flex', padding: '8px 0 16px', zIndex: 50,
    }}>
      {tabs.map((tab) => {
        const isActive = location.pathname.startsWith(tab.path)
        return (
          <button
            key={tab.path}
            onClick={() => navigate(tab.path)}
            style={{
              flex: 1, display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center', gap: 2,
              background: 'none', border: 'none', cursor: 'pointer',
              color: isActive ? 'var(--forest)' : 'var(--smoke)',
              fontSize: 11, fontWeight: isActive ? 700 : 500,
              fontFamily: 'var(--font-body)',
            }}
          >
            <span style={{ fontSize: 20 }}>{tab.icon}</span>
            {tab.label}
          </button>
        )
      })}
    </div>
  )
}
