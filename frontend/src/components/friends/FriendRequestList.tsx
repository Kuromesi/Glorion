import { useEffect, useRef } from 'react'
import type { FriendRequest } from '../../api/friends'
import Button from '../ui/Button'
import FriendsAvatar from './FriendsAvatar'

interface FriendRequestListProps {
  requests: FriendRequest[]
  open: boolean
  busyIds: Set<string>
  onClose: () => void
  onRespond: (request: FriendRequest, status: 'accepted' | 'declined') => void
}

export default function FriendRequestList({ requests, open, busyIds, onClose, onRespond }: FriendRequestListProps) {
  const dialogRef = useRef<HTMLElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const restoreTarget = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      )
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      restoreTarget?.focus()
    }
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="friends-request-overlay" role="presentation" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        className="friends-request-sheet friends-glass"
        role="dialog"
        aria-modal="true"
        aria-labelledby="friend-requests-title"
        onMouseDown={event => event.stopPropagation()}
      >
        <header>
          <div>
            <span>REQUESTS</span>
            <h2 id="friend-requests-title">好友请求</h2>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="关闭好友请求">
            ×
          </button>
        </header>
        <div className="friends-request-list">
          {requests.length === 0 ? (
            <p className="friends-empty">暂时没有新的好友请求</p>
          ) : (
            requests.map(request => (
              <article key={request.id} className="friends-request-row">
                <FriendsAvatar name={request.friend_display_name} avatarUrl={request.friend_avatar_url} size="md" />
                <div>
                  <strong>{request.friend_display_name}</strong>
                  <span>想加你为搭子</span>
                </div>
                <div className="friends-request-actions">
                  <Button
                    size="sm"
                    disabled={busyIds.has(request.id)}
                    onClick={() => onRespond(request, 'accepted')}
                    aria-label={`接受${request.friend_display_name}的好友请求`}
                  >
                    接受
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyIds.has(request.id)}
                    onClick={() => onRespond(request, 'declined')}
                    aria-label={`拒绝${request.friend_display_name}的好友请求`}
                  >
                    拒绝
                  </Button>
                </div>
              </article>
            ))
          )}
        </div>
      </section>
    </div>
  )
}
