// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import FriendsPage from './FriendsPage'
import { friendsApi } from '../api/friends'
import { membersApi } from '../api/members'
import { usersApi } from '../api/users'
import { startFriendCodeScanner } from '../components/friends/friend-code-scanner'

const navigate = vi.fn()
const showToast = vi.fn()

vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }))
vi.mock('../components/toast-context', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../api/friends', () => ({
  friendsApi: {
    list: vi.fn(),
    requests: vi.fn(),
    suggestions: vi.fn(),
    feed: vi.fn(),
    friendCode: vi.fn(),
    rotateFriendCode: vi.fn(),
    send: vi.fn(),
    respond: vi.fn(),
    remove: vi.fn(),
  },
}))
vi.mock('../api/users', () => ({ usersApi: { search: vi.fn() } }))
vi.mock('../api/members', () => ({ membersApi: { update: vi.fn() } }))
vi.mock('../components/friends/friend-code-scanner', () => ({ startFriendCodeScanner: vi.fn() }))

const response = <T>(data: T) =>
  Promise.resolve({ data: { success: true, data, error: null, pagination: null } }) as never

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  return render(createElement(QueryClientProvider, { client: queryClient }, createElement(FriendsPage)))
}

const friend = {
  id: 'friendship-1',
  requester_id: 'me',
  addressee_id: 'user-2',
  status: 'accepted' as const,
  source: 'search',
  created_at: '2026-07-11T00:00:00Z',
  updated_at: '2026-07-11T00:00:00Z',
  friend_id: 'user-2',
  friend_display_name: '小林',
  friend_avatar_url: null,
  shared_trips: 3,
  online: true,
  last_seen_at: '2026-07-11T00:00:00Z',
  is_editing: false,
}

beforeEach(() => {
  vi.clearAllMocks()
  window.history.replaceState({}, '', '/friends')
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.mocked(friendsApi.list).mockReturnValue(response([friend]))
  vi.mocked(friendsApi.requests).mockReturnValue(response([]))
  vi.mocked(friendsApi.suggestions).mockReturnValue(response([]))
  vi.mocked(friendsApi.feed).mockReturnValue(response([]))
  vi.mocked(friendsApi.friendCode).mockReturnValue(
    response({ friend_code: 'ABCD2345', share_url: 'https://glorion.test/friends#code=ABCD2345' }),
  )
  vi.mocked(friendsApi.send).mockReturnValue(response(friend))
  vi.mocked(friendsApi.respond).mockReturnValue(response(friend))
  vi.mocked(friendsApi.remove).mockReturnValue(response(undefined))
  vi.mocked(usersApi.search).mockReturnValue(response([]))
  vi.mocked(membersApi.update).mockResolvedValue({} as never)
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('FriendsPage', () => {
  it('renders the accepted design structure and loaded friend roster', async () => {
    const view = renderPage()

    expect(view.getByRole('heading', { name: '我的搭子' })).toBeTruthy()
    expect(view.getByRole('tab', { name: '搜索' })).toBeTruthy()
    expect(view.getByRole('tab', { name: '扫码' })).toBeTruthy()
    expect(view.getByRole('tab', { name: '我的码' })).toBeTruthy()
    expect(await view.findByText('小林')).toBeTruthy()
    expect(view.getByText('共同 3 段旅程')).toBeTruthy()
  })

  it('groups related scan and friend-code actions into paired rows', async () => {
    const view = renderPage()

    fireEvent.click(view.getByRole('tab', { name: '扫码' }))
    const openCamera = view.getByRole('button', { name: '打开相机扫码' })
    const uploadCode = view.getByLabelText('从相册选择搭子二维码')
    const scanActions = openCamera.closest('.friends-scan-actions')
    expect(scanActions).toBeTruthy()
    expect(scanActions).toBe(uploadCode.closest('.friends-scan-actions'))

    fireEvent.click(view.getByRole('tab', { name: '我的码' }))
    const copyLink = await view.findByRole('button', { name: '复制搭子链接' })
    const rotateCode = view.getByRole('button', { name: '重置搭子码' })
    const codeActions = copyLink.closest('.friends-code-actions')
    expect(codeActions).toBeTruthy()
    expect(codeActions).toBe(rotateCode.closest('.friends-code-actions'))
  })

  it('searches and sends a friend request once', async () => {
    vi.mocked(usersApi.search).mockReturnValue(
      response([
        {
          user_id: 'user-3',
          display_name: '安娜同学',
          avatar_url: null,
          friendship_id: null,
          status: null,
          direction: null,
        },
      ]),
    )
    const view = renderPage()

    fireEvent.change(view.getByRole('searchbox', { name: '搜索搭子' }), { target: { value: '安娜同学' } })
    await vi.advanceTimersByTimeAsync(350)
    expect(await view.findByText('安娜同学')).toBeTruthy()

    const add = view.getByRole('button', { name: '加安娜同学为搭子' })
    fireEvent.click(add)
    fireEvent.click(add)
    await waitFor(() => expect(friendsApi.send).toHaveBeenCalledTimes(1))
    expect(friendsApi.send).toHaveBeenCalledWith({ user_id: 'user-3' })
  })

  it('recovers after a rejected friend request without leaking the rejection', async () => {
    vi.mocked(usersApi.search).mockReturnValue(
      response([
        {
          user_id: 'user-3',
          display_name: '安娜同学',
          avatar_url: null,
          friendship_id: null,
          status: null,
          direction: null,
        },
      ]),
    )
    vi.mocked(friendsApi.send).mockRejectedValueOnce(new Error('network down'))
    const view = renderPage()

    fireEvent.change(view.getByRole('searchbox', { name: '搜索搭子' }), { target: { value: '安娜同学' } })
    await vi.advanceTimersByTimeAsync(350)
    const add = await view.findByRole('button', { name: '加安娜同学为搭子' })
    fireEvent.click(add)

    await waitFor(() => expect(friendsApi.send).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(add.hasAttribute('disabled')).toBe(false))
    expect(showToast).toHaveBeenCalledWith('好友请求发送失败', 'error')
  })

  it('accepts an incoming request from the request list', async () => {
    vi.mocked(friendsApi.requests).mockReturnValue(
      response([{ ...friend, id: 'request-1', status: 'pending' as const, friend_display_name: '苏苏' }]),
    )
    const view = renderPage()

    fireEvent.click(await view.findByRole('button', { name: '查看 1 个好友请求' }))
    fireEvent.click(view.getByRole('button', { name: '接受苏苏的好友请求' }))

    await waitFor(() => expect(friendsApi.respond).toHaveBeenCalledWith('request-1', 'accepted'))
    expect(showToast).toHaveBeenCalledWith('已和苏苏成为搭子', 'success')
  })

  it('traps focus in requests, closes on Escape, and restores the banner focus', async () => {
    vi.mocked(friendsApi.requests).mockReturnValue(
      response([{ ...friend, id: 'request-1', status: 'pending' as const, friend_display_name: '苏苏' }]),
    )
    const view = renderPage()
    const banner = await view.findByRole('button', { name: '查看 1 个好友请求' })
    banner.focus()
    fireEvent.click(banner)

    const close = view.getByRole('button', { name: '关闭好友请求' })
    await waitFor(() => expect(document.activeElement).toBe(close))
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(view.getByRole('button', { name: '拒绝苏苏的好友请求' }))
    fireEvent.keyDown(document, { key: 'Escape' })

    expect(view.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(banner)
  })

  it('refreshes the feed after accepting a trip invitation', async () => {
    vi.mocked(friendsApi.feed).mockReturnValue(
      response([
        {
          id: 'feed-1',
          type: 'trip_invitation',
          actor: { id: 'user-2', name: '小林', avatar_url: null },
          time: '2026-07-11T00:00:00Z',
          trip: { id: 'plan-1', title: '川西环线' },
          action: { type: 'accept_trip_invitation', target_id: 'member-1', plan_id: 'plan-1' },
          online: true,
          is_editing: true,
        },
      ]),
    )
    const view = renderPage()

    fireEvent.click(await view.findByRole('button', { name: '接受同行' }))

    await waitFor(() => expect(membersApi.update).toHaveBeenCalledWith('plan-1', 'member-1', { status: 'accepted' }))
    await waitFor(() => expect(friendsApi.feed).toHaveBeenCalledTimes(2))
  })

  it('shows and copies the friend-code share link', async () => {
    const view = renderPage()

    fireEvent.click(view.getByRole('tab', { name: '我的码' }))
    expect(await view.findByText('ABCD2345')).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: '复制搭子链接' }))

    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://glorion.test/friends#code=ABCD2345'),
    )
    expect(showToast).toHaveBeenCalledWith('搭子链接已复制', 'success')
  })

  it('shows a retry action when the friend code fails to load', async () => {
    vi.mocked(friendsApi.friendCode)
      .mockRejectedValueOnce(new Error('network down'))
      .mockReturnValueOnce(
        response({ friend_code: 'ABCD2345', share_url: 'https://glorion.test/friends#code=ABCD2345' }),
      )
    const view = renderPage()

    fireEvent.click(view.getByRole('tab', { name: '我的码' }))
    expect(await view.findByText('搭子码加载失败')).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: '重新加载搭子码' }))

    expect(await view.findByText('ABCD2345')).toBeTruthy()
    expect(friendsApi.friendCode).toHaveBeenCalledTimes(2)
  })

  it('confirms before removing a friend', async () => {
    const view = renderPage()

    fireEvent.click(await view.findByRole('button', { name: '管理小林' }))
    fireEvent.click(view.getByRole('button', { name: '删除搭子' }))
    expect(view.getByRole('dialog')).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: '删除' }))

    await waitFor(() => expect(friendsApi.remove).toHaveBeenCalledWith('friendship-1'))
  })

  it('requires confirmation before consuming a shared friend code', async () => {
    window.history.replaceState({}, '', '/friends#code=ABCD2345')

    const view = renderPage()

    expect(friendsApi.send).not.toHaveBeenCalled()
    expect(view.getByRole('dialog', { name: '添加搭子' })).toBeTruthy()
    expect(window.location.hash).toBe('')
    fireEvent.click(view.getByRole('button', { name: '确认添加' }))
    await waitFor(() => expect(friendsApi.send).toHaveBeenCalledWith({ friend_code: 'ABCD2345' }))
    expect(friendsApi.send).toHaveBeenCalledTimes(1)
    expect(showToast).toHaveBeenCalledWith('已成为搭子', 'success')
  })

  it('requires confirmation before consuming a scanned friend code', async () => {
    let scan: ((value: string) => void) | undefined
    vi.mocked(startFriendCodeScanner).mockImplementation(async (_video, onResult) => {
      scan = onResult
      return { stop: vi.fn() }
    })
    const view = renderPage()

    fireEvent.click(view.getByRole('tab', { name: '扫码' }))
    fireEvent.click(view.getByRole('button', { name: '打开相机扫码' }))
    await view.findByText('将搭子二维码放入框内')
    act(() => scan?.('https://glorion.test/friends#code=ABCD2345'))

    expect(friendsApi.send).not.toHaveBeenCalled()
    expect(await view.findByRole('dialog', { name: '添加搭子' })).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: '确认添加' }))
    await waitFor(() => expect(friendsApi.send).toHaveBeenCalledWith({ friend_code: 'ABCD2345' }))
  })
})
