import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { PlanPoint } from '../api/points'
import type { OnlineUser } from '../hooks/use-collab'
import './PresenceCluster.css'

interface Props {
  users: OnlineUser[]
  points: PlanPoint[]
  /** When provided (plan owner), a "邀请搭子" entry appears next to the cluster. */
  onInvite?: () => void
}

const MAX_VISIBLE = 2

function getInitial(name: string): string {
  const initial = Array.from(name.trim())[0]
  return initial ? initial.toUpperCase() : '?'
}

function avatarStyle(color: string): CSSProperties {
  return { '--presence-color': color } as CSSProperties
}

export default function PresenceCluster({ users, points, onInvite }: Props) {
  const [expanded, setExpanded] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const pointNames = useMemo(() => new Map(points.map(point => [point.id, point.name])), [points])
  const visibleUsers = users.slice(0, MAX_VISIBLE)
  const overflow = users.length - visibleUsers.length

  useEffect(() => {
    if (!expanded) return

    closeRef.current?.focus()

    const closePresence = () => {
      triggerRef.current?.focus()
      setExpanded(false)
    }

    const handleOutsideClick = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) closePresence()
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePresence()
    }

    document.addEventListener('mousedown', handleOutsideClick)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [expanded])

  // Render while anyone else is online, or when the owner can invite (so a solo
  // owner still gets an entry point instead of an empty canvas).
  if (users.length === 0 && !onInvite) return null

  return (
    <div ref={rootRef} className="presence-cluster">
      {users.length > 0 && (
        <button
          ref={triggerRef}
          type="button"
          className="presence-cluster__trigger"
          aria-label={expanded ? `${users.length} 位在线协作者已展开` : `查看 ${users.length} 位在线协作者`}
          aria-expanded={expanded}
          aria-controls={panelId}
          tabIndex={expanded ? -1 : 0}
          onClick={() => setExpanded(true)}
        >
          <span className="presence-cluster__stack" aria-hidden="true">
            {visibleUsers.map(user => (
              <span
                key={user.user_id}
                className="presence-cluster__avatar presence-cluster__avatar--compact"
                style={avatarStyle(user.color)}
                title={user.display_name}
              >
                {getInitial(user.display_name)}
              </span>
            ))}
            {overflow > 0 && <span className="presence-cluster__overflow">+{overflow}</span>}
          </span>
        </button>
      )}

      {onInvite && !expanded && (
        <button
          type="button"
          className="presence-cluster__invite"
          aria-label="邀请搭子共同编辑"
          title="邀请搭子共同编辑"
          onClick={onInvite}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 5v14M5 12h14" strokeLinecap="round" />
          </svg>
        </button>
      )}

      {expanded && (
        <section id={panelId} className="presence-cluster__panel" role="region" aria-label="在线协作者">
          <header className="presence-cluster__header">
            <div>
              <strong>{users.length} 人在线</strong>
              <span>协作状态实时更新</span>
            </div>
            <button
              ref={closeRef}
              type="button"
              className="presence-cluster__close"
              aria-label="收起在线协作者"
              onClick={() => {
                triggerRef.current?.focus()
                setExpanded(false)
              }}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M5.5 5.5l9 9m0-9l-9 9" />
              </svg>
            </button>
          </header>

          <ul className="presence-cluster__list">
            {users.map(user => {
              const focusedPoint = user.focus ? pointNames.get(user.focus) : null
              return (
                <li key={user.user_id} className="presence-cluster__person">
                  <span className="presence-cluster__avatar-wrap">
                    <span className="presence-cluster__avatar" style={avatarStyle(user.color)} aria-hidden="true">
                      {getInitial(user.display_name)}
                    </span>
                    <span className="presence-cluster__online-dot" aria-hidden="true" />
                  </span>
                  <span className="presence-cluster__person-copy">
                    <strong title={user.display_name}>{user.display_name || '未命名用户'}</strong>
                    <span
                      className={
                        focusedPoint
                          ? 'presence-cluster__status presence-cluster__status--active'
                          : 'presence-cluster__status'
                      }
                    >
                      {focusedPoint ? `正在查看 ${focusedPoint}` : '在线'}
                    </span>
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
