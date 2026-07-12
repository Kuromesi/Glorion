import { useNavigate, useLocation } from 'react-router-dom'
import { useFriendRequests } from '../hooks/use-friends'

const CalendarIcon = ({ active }: { active: boolean }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke={active ? 'var(--primary)' : 'var(--text-faint)'}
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

const UserIcon = ({ active }: { active: boolean }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke={active ? 'var(--primary)' : 'var(--text-faint)'}
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </svg>
)

const FriendsIcon = ({ active }: { active: boolean }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke={active ? 'var(--primary)' : 'var(--text-faint)'}
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="9" cy="8" r="3" />
    <path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
    <path d="M15.5 5.5a3 3 0 010 5.5M16 14c2.5.3 4.5 2.1 4.5 5" />
  </svg>
)

const tabs = [
  { path: '/plans', label: '规划', Icon: CalendarIcon },
  // { path: '/explore', label: '发现', Icon: CompassIcon }, // TODO: re-enable once polished (re-add CompassIcon)
  { path: '/friends', label: '搭子', Icon: FriendsIcon },
  { path: '/settings', label: '我的', Icon: UserIcon },
]

export default function TabBar() {
  const navigate = useNavigate()
  const location = useLocation()
  // Global perception of pending 搭子 requests: this query polls (use-friends.ts),
  // so the count stays fresh on whichever tab the user is looking at.
  const { data: friendRequests } = useFriendRequests()
  const requestCount = friendRequests?.length ?? 0

  const activeIndex = Math.max(
    0,
    tabs.findIndex(tab => location.pathname.startsWith(tab.path)),
  )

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
          background: 'var(--surface)',
          borderRadius: 28,
          display: 'flex',
          alignItems: 'center',
          padding: 6,
          gap: 4,
          position: 'relative',
          boxShadow: '0 4px 20px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.04)',
        }}
      >
        {/* Sliding pill that follows the active tab */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 6,
            left: 6,
            width: `calc((100% - 12px) / ${tabs.length})`,
            height: 'calc(100% - 12px)',
            borderRadius: 22,
            background: 'color-mix(in srgb, var(--primary) 12%, transparent)',
            transform: `translateX(${activeIndex * 100}%)`,
            // ease-out (not spring): the spring curve overshoots ~13% and, on a horizontal
            // slide, the pill would shoot past the bar's edge before settling.
            transition: 'transform 0.42s var(--ease-out)',
            zIndex: 0,
          }}
        />
        {tabs.map(tab => {
          const isActive = location.pathname.startsWith(tab.path)
          const badgeCount = tab.path === '/friends' ? requestCount : 0
          const hasBadge = badgeCount > 0
          const badgeLabel = badgeCount > 99 ? '99+' : String(badgeCount)
          return (
            <button
              key={tab.path}
              aria-label={hasBadge ? `${tab.label}（${badgeCount} 个新请求）` : tab.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => navigate(tab.path)}
              style={{
                flex: 1,
                position: 'relative',
                zIndex: 1,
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
              }}
            >
              <span
                style={{
                  position: 'relative',
                  display: 'block',
                  transition: 'transform 0.42s var(--ease-spring)',
                  transform: isActive ? 'translateY(-1px) scale(1.05)' : 'none',
                }}
              >
                <tab.Icon active={isActive} />
                {hasBadge ? (
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      top: -5,
                      left: '50%',
                      marginLeft: 3,
                      minWidth: 16,
                      height: 16,
                      padding: '0 4px',
                      borderRadius: 999,
                      background: 'var(--accent)',
                      color: '#fff',
                      fontSize: 10,
                      fontWeight: 700,
                      lineHeight: '16px',
                      textAlign: 'center',
                      border: '2px solid var(--surface)',
                      boxShadow: '0 2px 6px color-mix(in srgb, var(--accent) 50%, transparent)',
                    }}
                  >
                    {badgeLabel}
                  </span>
                ) : null}
              </span>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: isActive ? 700 : 500,
                  color: isActive ? 'var(--primary)' : 'var(--text-faint)',
                  transition: 'color 0.3s',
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
