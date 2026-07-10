// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import InvitePage from './InvitePage'
import { membersApi } from '../api/members'

const navigate = vi.fn()

vi.mock('react-router-dom', () => ({
  useParams: () => ({ id: 'member-1' }),
  useNavigate: () => navigate,
}))

vi.mock('../stores/auth-store', () => ({
  useAuthStore: (selector: (state: { token: string }) => unknown) => selector({ token: 'token' }),
}))

vi.mock('../api/members', () => ({
  membersApi: { update: vi.fn() },
}))

afterEach(cleanup)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(membersApi.update).mockResolvedValue({} as never)
})

describe('InvitePage', () => {
  it('waits for explicit confirmation instead of accepting on mount', () => {
    const view = render(createElement(InvitePage))

    expect(view.getByRole('button', { name: '接受邀请' })).toBeTruthy()
    expect(view.getByRole('button', { name: '拒绝邀请' })).toBeTruthy()
    expect(membersApi.update).not.toHaveBeenCalled()
  })

  it('accepts or declines only after the corresponding action', async () => {
    const view = render(createElement(InvitePage))

    fireEvent.click(view.getByRole('button', { name: '接受邀请' }))
    await waitFor(() =>
      expect(membersApi.update).toHaveBeenCalledWith('member-1', 'member-1', {
        status: 'accepted',
      }),
    )
    expect(await view.findByText('已成功加入规划！')).toBeTruthy()

    cleanup()
    vi.clearAllMocks()
    vi.mocked(membersApi.update).mockResolvedValue({} as never)
    const declineView = render(createElement(InvitePage))
    fireEvent.click(declineView.getByRole('button', { name: '拒绝邀请' }))
    await waitFor(() =>
      expect(membersApi.update).toHaveBeenCalledWith('member-1', 'member-1', {
        status: 'declined',
      }),
    )
    expect(await declineView.findByText('已拒绝这份邀请')).toBeTruthy()
  })
})
