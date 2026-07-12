import { useId, useState } from 'react'
import type { FriendRequest } from '../../api/friends'
import { relativeTimeLabel } from '../../utils/relative-time'
import FriendsAvatar from './FriendsAvatar'

interface FriendRequestPanelProps {
  requests: FriendRequest[]
  busyIds: Set<string>
  onRespond: (request: FriendRequest, status: 'accepted' | 'declined') => void
}

/**
 * 搭子申请：置顶横幅，点击就地展开为一份简洁列表（方案 B 卡片），
 * 不再弹出底部抽屉。全局感知由 TabBar 的徽标承担。
 */
export default function FriendRequestPanel({ requests, busyIds, onRespond }: FriendRequestPanelProps) {
  const [expanded, setExpanded] = useState(false)
  const listId = useId()

  if (requests.length === 0) return null

  const previewNames = requests
    .slice(0, 2)
    .map(request => request.friend_display_name)
    .join('、')

  return (
    <section className="friends-request-banner" data-expanded={expanded}>
      <button
        type="button"
        className="friends-request-banner__head"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setExpanded(open => !open)}
      >
        <span className="friends-request-stack">
          {requests.slice(0, 3).map(request => (
            <FriendsAvatar
              key={request.id}
              name={request.friend_display_name}
              avatarUrl={request.friend_avatar_url}
              size="sm"
            />
          ))}
        </span>
        <span className="friends-request-banner__text">
          <strong>{requests.length} 个新的好友请求</strong>
          <small>{previewNames} 想加你为搭子</small>
        </span>
        <svg
          className="friends-request-banner__chevron"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {expanded ? (
        <ul className="friends-request-list" id={listId}>
          {requests.map(request => {
            const busy = busyIds.has(request.id)
            return (
              <li key={request.id} className="friends-request-item">
                <FriendsAvatar
                  name={request.friend_display_name}
                  avatarUrl={request.friend_avatar_url}
                  size="md"
                />
                <div className="friends-request-item__who">
                  <strong>{request.friend_display_name}</strong>
                  <span>想加你为搭子 · {relativeTimeLabel(request.created_at)}</span>
                </div>
                <div className="friends-request-item__acts">
                  <button
                    type="button"
                    className="friends-request-icon friends-request-icon--accept"
                    disabled={busy}
                    onClick={() => onRespond(request, 'accepted')}
                    aria-label={`接受${request.friend_display_name}的好友请求`}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 12l5 5L20 6" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="friends-request-icon friends-request-icon--decline"
                    disabled={busy}
                    onClick={() => onRespond(request, 'declined')}
                    aria-label={`拒绝${request.friend_display_name}的好友请求`}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}
