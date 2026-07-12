// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import SharePanel from './SharePanel'
import { membersApi, type PlanCollaborator, type PlanMember } from '../api/members'

const showToast = vi.fn()

vi.mock('gsap', () => ({
  default: { registerPlugin: vi.fn(), from: vi.fn() },
}))

vi.mock('@gsap/react', () => ({
  useGSAP: (callback: () => void) => callback(),
}))

vi.mock('./toast-context', () => ({
  useToast: () => ({ showToast }),
}))

// The friends tab renders FriendPicker, which pulls the friend list via react-query.
// Stub the hook so SharePanel can render without a QueryClientProvider.
vi.mock('../hooks/use-friends', () => ({
  useFriends: () => ({ data: [], isLoading: false, isError: false }),
}))

vi.mock('../api/members', () => ({
  membersApi: {
    list: vi.fn(),
    collaborators: vi.fn(),
    invite: vi.fn(),
    remove: vi.fn(),
  },
}))

const pendingMember: PlanMember = {
  id: 'member-1',
  plan_id: 'plan-1',
  user_id: 'user-2',
  role: 'editor',
  status: 'pending',
  invited_by: 'owner-1',
  user_display_name: 'Alice',
  user_email: 'alice@example.com',
  created_at: '2026-07-10T00:00:00Z',
  updated_at: '2026-07-10T00:00:00Z',
}

const ownerCollaborator: PlanCollaborator = {
  user_id: 'owner-1',
  display_name: 'Alice',
  avatar_url: null,
  role: 'owner',
}

const apiResponse = <T>(data: T[]) =>
  Promise.resolve({ data: { success: true, data, error: null, pagination: null } })

afterEach(cleanup)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(membersApi.list).mockReturnValue(apiResponse([pendingMember]) as never)
  vi.mocked(membersApi.collaborators).mockReturnValue(apiResponse([ownerCollaborator]) as never)
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
})

describe('SharePanel permissions', () => {
  it('defaults the owner to the friends tab with an email fallback tab', () => {
    const view = render(
      createElement(SharePanel, {
        planId: 'plan-1',
        canManage: true,
        onClose: vi.fn(),
        trip: { city: '京都', days: 5, visibility: 'private' },
      }),
    )

    // Friends tab is active by default; the email input lives behind the 邮箱 tab.
    expect(view.getByRole('dialog', { name: '邀请搭子共同编辑' })).toBeTruthy()
    expect(view.getByText('京都')).toBeTruthy()
    expect(view.getByText('5 天 · 仅自己')).toBeTruthy()
    expect(view.getByRole('tab', { name: '我的搭子' }).getAttribute('aria-selected')).toBe('true')
    expect(view.queryByRole('textbox', { name: '搭子邮箱' })).toBeNull()
    expect(view.getByRole('tab', { name: '邮箱邀请' })).toBeTruthy()
  })

  it('lets the plan owner invite by email and remove collaborators', async () => {
    const view = render(createElement(SharePanel, { planId: 'plan-1', canManage: true, onClose: vi.fn() }))

    fireEvent.click(view.getByRole('tab', { name: '邮箱邀请' }))
    expect(view.getByRole('textbox', { name: '搭子邮箱' })).toBeTruthy()
    expect(view.getByRole('button', { name: '邀请搭子' })).toBeTruthy()
    await waitFor(() => expect(view.getByRole('button', { name: '移除 Alice' })).toBeTruthy())
  })

  it('opens straight to the email tab when initialTab is email', () => {
    const view = render(
      createElement(SharePanel, { planId: 'plan-1', canManage: true, onClose: vi.fn(), initialTab: 'email' }),
    )

    expect(view.getByRole('tab', { name: '邮箱邀请' }).getAttribute('aria-selected')).toBe('true')
    expect(view.getByRole('textbox', { name: '搭子邮箱' })).toBeTruthy()
  })

  it('shows collaborators a read-only member list', async () => {
    const view = render(createElement(SharePanel, { planId: 'plan-1', canManage: false, onClose: vi.fn() }))

    expect(view.queryByRole('tab', { name: '搭子' })).toBeNull()
    expect(view.queryByRole('textbox', { name: '搭子邮箱' })).toBeNull()
    // Read-only collaborator roster: name + role, no email, no remove control.
    await waitFor(() => expect(view.getByText('Alice')).toBeTruthy())
    expect(view.getByText('拥有者')).toBeTruthy()
    expect(view.queryByText('alice@example.com')).toBeNull()
    expect(view.queryByRole('button', { name: '移除 Alice' })).toBeNull()
    expect(view.getByText('只有规划所有者可以邀请或移除成员')).toBeTruthy()
  })

  it('copies an acceptance link for pending invitations', async () => {
    const view = render(createElement(SharePanel, { planId: 'plan-1', canManage: true, onClose: vi.fn() }))

    fireEvent.click(view.getByRole('tab', { name: '邮箱邀请' }))
    const copyButton = await view.findByRole('button', { name: '复制 Alice 的邀请链接' })
    fireEvent.click(copyButton)

    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        `${window.location.origin}/invites/${pendingMember.id}`,
      ),
    )
    expect(showToast).toHaveBeenCalledWith('邀请链接已复制', 'success')
  })

  it('closes with Escape', () => {
    const onClose = vi.fn()
    const view = render(createElement(SharePanel, { planId: 'plan-1', canManage: true, onClose }))

    fireEvent.keyDown(view.getByRole('dialog', { name: '邀请搭子共同编辑' }), { key: 'Escape' })

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('does not close the share panel when dismissing the nested remove confirmation', async () => {
    const onClose = vi.fn()
    const view = render(createElement(SharePanel, { planId: 'plan-1', canManage: true, onClose }))
    fireEvent.click(view.getByRole('tab', { name: '邮箱邀请' }))
    fireEvent.click(await view.findByRole('button', { name: '移除 Alice' }))

    const removeDialog = view.getByRole('dialog', { name: '移除搭子' })
    fireEvent.mouseDown(removeDialog.parentElement as HTMLElement)

    expect(onClose).not.toHaveBeenCalled()
    expect(view.queryByRole('dialog', { name: '移除搭子' })).toBeNull()
  })
})
