interface FriendsAvatarProps {
  name: string
  avatarUrl?: string | null
  online?: boolean
  size?: 'sm' | 'md'
}

const AVATAR_COLORS = ['#2fa98f', '#e0654e', '#9b7fd4', '#4f9dad', '#d99a2b', '#6f9e5a']

function colorFor(name: string) {
  const total = Array.from(name).reduce((sum, char) => sum + (char.codePointAt(0) ?? 0), 0)
  return AVATAR_COLORS[total % AVATAR_COLORS.length]
}

export default function FriendsAvatar({ name, avatarUrl, online = false, size = 'md' }: FriendsAvatarProps) {
  const className = `friends-avatar friends-avatar--${size}`
  return (
    <span className={className} style={{ background: colorFor(name) }} aria-hidden="true">
      {(name.trim()[0] || '?').toUpperCase()}
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt=""
          onError={event => {
            event.currentTarget.style.display = 'none'
          }}
        />
      ) : null}
      <span className={`friends-avatar__status${online ? ' is-online' : ''}`} />
    </span>
  )
}
