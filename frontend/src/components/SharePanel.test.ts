// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import SharePanel from './SharePanel'
import { membersApi, type PlanMember } from '../api/members'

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

vi.mock('../api/members', () => ({
  membersApi: {
    list: vi.fn(),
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

const apiResponse = (members: PlanMember[]) =>
  Promise.resolve({ data: { success: true, data: members, error: null, pagination: null } })

afterEach(cleanup)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(membersApi.list).mockReturnValue(apiResponse([pendingMember]) as never)
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
})

describe('SharePanel permissions', () => {
  it('lets the plan owner invite and remove collaborators', async () => {
    const view = render(createElement(SharePanel, { planId: 'plan-1', canManage: true, onClose: vi.fn() }))

    expect(view.getByRole('textbox', { name: '搭子邮箱' })).toBeTruthy()
    expect(view.getByRole('button', { name: '邀请搭子' })).toBeTruthy()
    await waitFor(() => expect(view.getByRole('button', { name: '移除 Alice' })).toBeTruthy())
  })

  it('shows collaborators a read-only member list', async () => {
    const view = render(createElement(SharePanel, { planId: 'plan-1', canManage: false, onClose: vi.fn() }))

    expect(view.queryByRole('textbox', { name: '搭子邮箱' })).toBeNull()
    expect(view.queryByRole('button', { name: '邀请搭子' })).toBeNull()
    await waitFor(() => expect(view.getByText('Alice')).toBeTruthy())
    expect(view.queryByRole('button', { name: '移除 Alice' })).toBeNull()
    expect(view.getByText('只有规划所有者可以邀请或移除成员')).toBeTruthy()
  })

  it('copies an acceptance link for pending invitations', async () => {
    const view = render(createElement(SharePanel, { planId: 'plan-1', canManage: true, onClose: vi.fn() }))

    const copyButton = await view.findByRole('button', { name: '复制 Alice 的邀请链接' })
    fireEvent.click(copyButton)

    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        `${window.location.origin}/invites/${pendingMember.id}`,
      ),
    )
    expect(showToast).toHaveBeenCalledWith('邀请链接已复制', 'success')
  })
})
