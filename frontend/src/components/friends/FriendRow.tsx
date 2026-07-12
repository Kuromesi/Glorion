import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Friendship } from '../../api/friends'
import FriendsAvatar from './FriendsAvatar'

interface FriendRowProps {
  friendship: Friendship
  onRemove: (friendship: Friendship) => void
  onInvite: (friendship: Friendship) => void
}

function lastSeenLabel(friendship: Friendship) {
  if (friendship.online) return '在线'
  if (!friendship.last_seen_at) return `共同 ${friendship.shared_trips} 段旅程`
  const elapsed = Date.now() - new Date(friendship.last_seen_at).getTime()
  const minutes = Math.max(1, Math.floor(elapsed / 60_000))
  if (minutes < 60) return `最近活跃 ${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `最近活跃 ${hours} 小时前`
  return `最近活跃 ${Math.floor(hours / 24)} 天前`
}

export default function FriendRow({ friendship, onRemove, onInvite }: FriendRowProps) {
  const navigate = useNavigate()
  const [managing, setManaging] = useState(false)

  const handleOpenProfile = () => {
    navigate(`/u/${friendship.friend_id}`)
  }

  const handleRowKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      handleOpenProfile()
    }
  }

  return (
    <article
      className="friends-row"
      role="button"
      tabIndex={0}
      aria-label={`查看${friendship.friend_display_name}的主页`}
      onClick={handleOpenProfile}
      onKeyDown={handleRowKeyDown}
    >
      <FriendsAvatar
        name={friendship.friend_display_name}
        avatarUrl={friendship.friend_avatar_url}
        online={friendship.online}
      />
      <div className="friends-row__who">
        <strong>{friendship.friend_display_name}</strong>
        <span>{lastSeenLabel(friendship)}</span>
      </div>
      <span className="friends-row__trips" title={`共同 ${friendship.shared_trips} 段旅程`}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 21s-7-6.5-7-11a7 7 0 0114 0c0 4.5-7 11-7 11z" />
          <circle cx="12" cy="10" r="2.4" />
        </svg>
        {friendship.shared_trips}
        <span className="friends-sr-only">共同 {friendship.shared_trips} 段旅程</span>
      </span>
      <button
        type="button"
        className="friends-row__invite"
        onClick={event => {
          event.stopPropagation()
          onInvite(friendship)
        }}
      >
        邀请
      </button>
      <button
        type="button"
        className="friends-row__manage"
        aria-label={`管理${friendship.friend_display_name}`}
        aria-expanded={managing}
        onClick={event => {
          event.stopPropagation()
          setManaging(value => !value)
        }}
      >
        •••
      </button>
      {managing ? (
        <div className="friends-row__menu">
          <button
            type="button"
            onClick={event => {
              event.stopPropagation()
              onRemove(friendship)
            }}
          >
            删除搭子
          </button>
        </div>
      ) : null}
    </article>
  )
}
