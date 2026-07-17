import { useNavigate, useLocation } from 'react-router-dom'
import type { CSSProperties } from 'react'
import { useFriendRequests } from '../hooks/use-friends'
import './TabBar.css'

const CalendarIcon = ({ active: _active }: { active: boolean }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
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

const UserIcon = ({ active: _active }: { active: boolean }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </svg>
)

const FriendsIcon = ({ active: _active }: { active: boolean }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="9" cy="8" r="3" />
    <path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
    <path d="M15.5 5.5a3 3 0 010 5.5M16 14c2.5.3 4.5 2.1 4.5 5" />
  </svg>
)

// NOTE: /explore ships as a deep-link-only route (see App.tsx) — no tab entry yet.
// Its CompassIcon was removed as dead code; re-add both together when 发现 returns.
const tabs = [
  { path: '/plans', label: '规划', Icon: CalendarIcon },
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

  // -1 on routes with no tab (e.g. deep-linked /explore): keep the pill parked at 0
  // for the transform, but hide it so it doesn't falsely sit under 规划.
  const matchedIndex = tabs.findIndex(tab => location.pathname.startsWith(tab.path))
  const activeIndex = Math.max(0, matchedIndex)

  return (
    <nav className="tab-nav" aria-label="主导航">
      <div className="tab-nav__brand" aria-label="Glorion 旅行编辑部">
        <span aria-hidden="true">✦</span>
        <div>
          <strong>Glorion</strong>
          <small>旅行编辑部</small>
        </div>
      </div>
      <div className="tab-nav__rail">
        {/* Sliding pill that follows the active tab */}
        <div
          aria-hidden="true"
          className="tab-nav__indicator"
          style={
            {
              '--active-index': activeIndex,
              '--tab-count': tabs.length,
              opacity: matchedIndex < 0 ? 0 : 1,
            } as CSSProperties
          }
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
              className={`tab-nav__item${isActive ? ' is-active' : ''}`}
            >
              <span className="tab-nav__icon">
                <tab.Icon active={isActive} />
                {hasBadge ? (
                  <span aria-hidden="true" className="tab-nav__badge">
                    {badgeLabel}
                  </span>
                ) : null}
              </span>
              <span className="tab-nav__label">{tab.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
