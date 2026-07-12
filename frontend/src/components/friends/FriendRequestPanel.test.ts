// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { createElement } from 'react'
import FriendRequestPanel from './FriendRequestPanel'
import type { FriendRequest } from '../../api/friends'

function request(id: string, name: string): FriendRequest {
  return {
    id: `req-${id}`,
    requester_id: id,
    addressee_id: 'me',
    status: 'pending',
    source: 'search',
    created_at: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
    updated_at: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
    friend_id: id,
    friend_display_name: name,
    friend_avatar_url: null,
    shared_trips: 0,
    online: false,
    last_seen_at: null,
    is_editing: false,
  }
}

afterEach(cleanup)

describe('FriendRequestPanel', () => {
  it('renders nothing when there are no requests', () => {
    const { container } = render(
      createElement(FriendRequestPanel, { requests: [], busyIds: new Set<string>(), onRespond: vi.fn() }),
    )
    expect(container.firstChild).toBeNull()
  })

  it('shows a collapsed summary and hides the list until expanded', () => {
    const view = render(
      createElement(FriendRequestPanel, {
        requests: [request('a', 'kuromesi'), request('b', '林小雨')],
        busyIds: new Set<string>(),
        onRespond: vi.fn(),
      }),
    )

    const head = view.getByRole('button', { expanded: false })
    expect(head.textContent).toContain('2 个新的好友请求')
    expect(head.textContent).toContain('kuromesi、林小雨 想加你为搭子')
    expect(view.queryByRole('list')).toBeNull()
  })

  it('expands to reveal accept / decline actions per request', () => {
    const view = render(
      createElement(FriendRequestPanel, {
        requests: [request('a', 'kuromesi')],
        busyIds: new Set<string>(),
        onRespond: vi.fn(),
      }),
    )

    fireEvent.click(view.getByRole('button', { expanded: false }))
    expect(view.getByRole('list')).toBeTruthy()
    expect(view.getByRole('button', { name: '接受kuromesi的好友请求' })).toBeTruthy()
    expect(view.getByRole('button', { name: '拒绝kuromesi的好友请求' })).toBeTruthy()
  })

  it('calls onRespond with the chosen status', () => {
    const onRespond = vi.fn()
    const req = request('a', 'kuromesi')
    const view = render(
      createElement(FriendRequestPanel, { requests: [req], busyIds: new Set<string>(), onRespond }),
    )

    fireEvent.click(view.getByRole('button', { expanded: false }))
    fireEvent.click(view.getByRole('button', { name: '接受kuromesi的好友请求' }))
    expect(onRespond).toHaveBeenCalledWith(req, 'accepted')

    fireEvent.click(view.getByRole('button', { name: '拒绝kuromesi的好友请求' }))
    expect(onRespond).toHaveBeenCalledWith(req, 'declined')
  })

  it('disables actions for requests that are being processed', () => {
    const view = render(
      createElement(FriendRequestPanel, {
        requests: [request('a', 'kuromesi')],
        busyIds: new Set<string>(['req-a']),
        onRespond: vi.fn(),
      }),
    )

    fireEvent.click(view.getByRole('button', { expanded: false }))
    expect(view.getByRole('button', { name: '接受kuromesi的好友请求' })).toHaveProperty('disabled', true)
    expect(view.getByRole('button', { name: '拒绝kuromesi的好友请求' })).toHaveProperty('disabled', true)
  })
})
