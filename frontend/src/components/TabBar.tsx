import { useNavigate, useLocation } from 'react-router-dom'

const CalendarIcon = ({ active }: { active: boolean }) => (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke={active ? 'var(--forest)' : 'var(--smoke)'}
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 8h18" />
    <path d="M8 2v4" />
    <path d="M16 2v4" />
  </svg>
)

const CompassIcon = ({ active }: { active: boolean }) => (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke={active ? 'var(--forest)' : 'var(--smoke)'}
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="12" r="10" />
    <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88" />
  </svg>
)

const UserIcon = ({ active }: { active: boolean }) => (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke={active ? 'var(--forest)' : 'var(--smoke)'}
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </svg>
)

const tabs = [
  { path: '/plans', label: '规划', Icon: CalendarIcon },
  // { path: '/explore', label: '发现', Icon: CompassIcon }, // TODO: 完善后再透出
  { path: '/settings', label: '我的', Icon: UserIcon },
]

export default function TabBar() {
  const navigate = useNavigate()
  const location = useLocation()

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 12,
        left: 16,
        right: 16,
        zIndex: 50,
      }}
    >
      <div
        style={{
          height: 56,
          background: 'var(--cream)',
          borderRadius: 28,
          display: 'flex',
          alignItems: 'center',
          padding: '0 8px',
          gap: 4,
          boxShadow: '0 4px 20px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.04)',
        }}
      >
        {tabs.map(tab => {
          const isActive = location.pathname.startsWith(tab.path)
          return (
            <button
              key={tab.path}
              aria-label={tab.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => navigate(tab.path)}
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 3,
                cursor: 'pointer',
                minHeight: 44,
                padding: '6px 0',
                borderRadius: 20,
                border: 'none',
                background: 'transparent',
                fontFamily: 'var(--font-body)',
                transition: 'all 0.3s',
              }}
            >
              <tab.Icon active={isActive} />
              <span
                style={{
                  fontSize: 10,
                  fontWeight: isActive ? 700 : 500,
                  color: isActive ? 'var(--forest)' : 'var(--smoke)',
                }}
              >
                {tab.label}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
