import type { FeedEvent } from '../../api/friends'
import FriendsAvatar from './FriendsAvatar'

interface FriendFeedProps {
  events: FeedEvent[]
  onAction: (event: FeedEvent) => void
}

function bodyFor(event: FeedEvent) {
  const title = event.trip?.title
  switch (event.type) {
    case 'trip_invitation':
      return (
        <>
          邀你同行 <b>《{title}》</b>
        </>
      )
    case 'public_trip_updated':
      return (
        <>
          公开了或更新了 <b>《{title}》</b>
        </>
      )
    case 'friendship_accepted':
      return (
        <>
          和你 <b>成为搭子</b>
        </>
      )
    default:
      return title ? (
        <>
          更新了 <b>《{title}》</b>
        </>
      ) : (
        <>有一条新的搭子动态</>
      )
  }
}

function actionLabel(event: FeedEvent) {
  if (event.type === 'trip_invitation') return '接受同行'
  if (event.online && event.is_editing) return '邀 ta 一起'
  if (event.type === 'public_trip_updated') return '去看看'
  return '看主页'
}

function eventTimeLabel(value: string) {
  const time = new Date(value)
  if (Number.isNaN(time.getTime())) return value
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - time.getTime()) / 60_000))
  if (elapsedMinutes < 1) return '刚刚'
  if (elapsedMinutes < 60) return `${elapsedMinutes} 分钟前`
  if (elapsedMinutes < 24 * 60) return `${Math.floor(elapsedMinutes / 60)} 小时前`
  return time.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

export default function FriendFeed({ events, onAction }: FriendFeedProps) {
  if (events.length === 0)
    return <div className="friends-feed-empty friends-glass">好友公开规划、同行邀请和新搭子会出现在这里。</div>
  return (
    <div className="friends-feed">
      {events.map((event, index) => (
        <article
          key={event.id}
          className={`friends-feed-card friends-glass${event.online && event.is_editing ? ' is-hot' : ''}`}
          style={{ animationDelay: `${index * 70}ms` }}
        >
          <header>
            <FriendsAvatar name={event.actor.name} avatarUrl={event.actor.avatar_url} online={event.online} size="sm" />
            <strong>{event.actor.name}</strong>
            <time dateTime={event.time}>{eventTimeLabel(event.time)}</time>
          </header>
          <p>{bodyFor(event)}</p>
          {event.online && event.is_editing ? <span className="friends-feed-chip">在线 · 适合现在一起弄</span> : null}
          {event.type === 'trip_invitation' ? <span className="friends-feed-chip is-warm">待你回应</span> : null}
          <button
            type="button"
            className={`friends-feed-action friends-feed-action--${event.type === 'trip_invitation' ? 'primary' : event.online && event.is_editing ? 'warm' : 'ghost'}`}
            onClick={() => onAction(event)}
          >
            {actionLabel(event)}
          </button>
        </article>
      ))}
    </div>
  )
}
