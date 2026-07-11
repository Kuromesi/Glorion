// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import FriendPicker from './FriendPicker'
import type { Friendship } from '../../api/friends'

const useFriends = vi.fn()
vi.mock('../../hooks/use-friends', () => ({
  useFriends: () => useFriends(),
}))

function friend(id: string, name: string, online: boolean): Friendship {
  return {
    id: `friendship-${id}`,
    requester_id: 'me',
    addressee_id: id,
    status: 'accepted',
    source: 'search',
    created_at: '2026-07-10T00:00:00Z',
    updated_at: '2026-07-10T00:00:00Z',
    friend_id: id,
    friend_display_name: name,
    friend_avatar_url: null,
    shared_trips: 0,
    online,
    last_seen_at: null,
    is_editing: false,
  }
}

const ready = (friends: Friendship[]) => ({ data: friends, isLoading: false, isError: false })

afterEach(cleanup)
beforeEach(() => vi.clearAllMocks())

describe('FriendPicker', () => {
  it('lists online friends before offline ones', () => {
    useFriends.mockReturnValue(ready([friend('a', '离线阿哲', false), friend('b', '在线小林', true)]))
    const { container } = render(
      createElement(FriendPicker, {
        existingMemberUserIds: new Set<string>(),
        onInvite: vi.fn(),
        inviting: false,
      }),
    )
    const rows = Array.from(container.querySelectorAll('.friend-picker__row'))
    expect(rows[0].textContent).toContain('在线小林')
    expect(rows[1].textContent).toContain('离线阿哲')
  })

  it('disables friends already sharing the plan', () => {
    useFriends.mockReturnValue(ready([friend('a', '阿哲', true)]))
    const view = render(
      createElement(FriendPicker, {
        existingMemberUserIds: new Set(['a']),
        onInvite: vi.fn(),
        inviting: false,
      }),
    )
    const row = view.getByRole('button', { name: /阿哲/ }) as HTMLButtonElement
    expect(row.disabled).toBe(true)
    expect(view.getByText('已在共享')).toBeTruthy()
  })

  it('counts selected friends in the invite button and invites them', async () => {
    const onInvite = vi.fn().mockResolvedValue(undefined)
    useFriends.mockReturnValue(ready([friend('a', '阿哲', true), friend('b', '小林', true)]))
    const view = render(
      createElement(FriendPicker, {
        existingMemberUserIds: new Set<string>(),
        onInvite,
        inviting: false,
      }),
    )

    expect(view.getByRole('button', { name: '选择搭子后邀请' })).toBeTruthy()

    fireEvent.click(view.getByRole('button', { name: /阿哲/ }))
    fireEvent.click(view.getByRole('button', { name: /小林/ }))
    const submit = view.getByRole('button', { name: '邀请 2 位搭子' })

    fireEvent.click(submit)
    await waitFor(() => expect(onInvite).toHaveBeenCalledWith(['a', 'b']))
  })

  it('shows an empty state when there are no friends', () => {
    useFriends.mockReturnValue(ready([]))
    const view = render(
      createElement(FriendPicker, {
        existingMemberUserIds: new Set<string>(),
        onInvite: vi.fn(),
        inviting: false,
      }),
    )
    expect(view.getByText('还没有搭子，先去「搭子」页添加吧')).toBeTruthy()
  })
})
