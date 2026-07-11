import { useMemo, useState } from 'react'
import { useFriends } from '../../hooks/use-friends'
import type { Friendship } from '../../api/friends'
import FriendsAvatar from './FriendsAvatar'
import './FriendPicker.css'

interface FriendPickerProps {
  /** user_ids already invited to or editing this plan — shown as "已在共享". */
  existingMemberUserIds: Set<string>
  /** Parent performs the invites, merges the roster, and reports errors. */
  onInvite: (userIds: string[]) => Promise<void>
  inviting: boolean
}

function sortOnlineFirst(a: Friendship, b: Friendship) {
  if (a.online === b.online) return 0
  return a.online ? -1 : 1
}

export default function FriendPicker({ existingMemberUserIds, onInvite, inviting }: FriendPickerProps) {
  const { data: friends, isLoading, isError } = useFriends()
  const [term, setTerm] = useState('')
  const [selected, setSelected] = useState<Set<string>>(() => new Set())

  const rows = useMemo(() => {
    const list = friends ?? []
    const needle = term.trim().toLowerCase()
    const filtered = needle ? list.filter(f => f.friend_display_name.toLowerCase().includes(needle)) : list
    return [...filtered].sort(sortOnlineFirst)
  }, [friends, term])

  const toggle = (friendId: string) => {
    setSelected(previous => {
      const next = new Set(previous)
      if (next.has(friendId)) next.delete(friendId)
      else next.add(friendId)
      return next
    })
  }

  const handleInvite = async () => {
    if (selected.size === 0 || inviting) return
    const ids = Array.from(selected)
    await onInvite(ids)
    // The parent resolves only after the roster reflects the new members, so it is
    // safe to clear the selection here; already-invited friends fall out via props.
    setSelected(new Set())
  }

  return (
    <div className="friend-picker">
      <label className="friends-search-field friend-picker__search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="M21 21l-4-4" />
        </svg>
        <input
          type="search"
          aria-label="搜索搭子"
          value={term}
          onChange={event => setTerm(event.target.value)}
          placeholder="按昵称搜索搭子"
        />
      </label>

      <div className="friend-picker__list" role="group" aria-label="选择要邀请的搭子">
        {isLoading ? (
          <p className="friend-picker__state">正在加载搭子…</p>
        ) : isError ? (
          <p className="friend-picker__state" role="alert">
            搭子列表加载失败
          </p>
        ) : rows.length === 0 ? (
          <p className="friend-picker__state">{term.trim() ? '没有匹配的搭子' : '还没有搭子，先去「搭子」页添加吧'}</p>
        ) : (
          rows.map(friend => {
            const alreadyMember = existingMemberUserIds.has(friend.friend_id)
            const isSelected = selected.has(friend.friend_id)
            return (
              <button
                key={friend.friend_id}
                type="button"
                className={`friend-picker__row${isSelected ? ' is-selected' : ''}`}
                disabled={alreadyMember || inviting}
                aria-pressed={isSelected}
                onClick={() => toggle(friend.friend_id)}
              >
                <FriendsAvatar
                  name={friend.friend_display_name}
                  avatarUrl={friend.friend_avatar_url}
                  online={friend.online}
                  size="sm"
                />
                <span className="friend-picker__who">
                  <strong>{friend.friend_display_name}</strong>
                  <span>{friend.online ? '在线' : `共 ${friend.shared_trips} 段旅程`}</span>
                </span>
                {alreadyMember ? (
                  <span className="friend-picker__badge">已在共享</span>
                ) : (
                  <span className="friend-picker__check" aria-hidden="true">
                    {isSelected ? '✓' : ''}
                  </span>
                )}
              </button>
            )
          })
        )}
      </div>

      <button
        type="button"
        className="friend-picker__submit"
        disabled={selected.size === 0 || inviting}
        onClick={handleInvite}
      >
        {inviting ? '邀请中…' : selected.size > 0 ? `邀请 ${selected.size} 位搭子` : '选择搭子后邀请'}
      </button>
    </div>
  )
}
