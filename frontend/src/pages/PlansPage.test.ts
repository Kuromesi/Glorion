// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import PlansPage from './PlansPage'
import { plansApi } from '../api/plans'
import type { TripPlan } from '../types/api'

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  prepend: vi.fn(),
  remove: vi.fn(),
  showToast: vi.fn(),
  user: { id: 'owner-1', display_name: '小林', avatar_url: null as string | null },
  query: {
    data: [] as TripPlan[],
    isLoading: false,
    isError: false,
  },
}))

vi.mock('react-router-dom', () => ({
  useNavigate: () => mocks.navigate,
}))

vi.mock('../hooks/use-plans', () => ({
  usePlans: () => mocks.query,
  usePlansCache: () => ({ prepend: mocks.prepend, remove: mocks.remove }),
}))

vi.mock('../api/plans', () => ({
  plansApi: { create: vi.fn(), delete: vi.fn() },
}))

vi.mock('../stores/auth-store', () => ({
  useAuthStore: () => ({ user: mocks.user }),
}))

vi.mock('../components/toast-context', () => ({
  useToast: () => ({ showToast: mocks.showToast }),
}))

vi.mock('../utils/greeting', () => ({
  greeting: () => '晚上好',
}))

const ownerPlan: TripPlan = {
  id: 'plan-1',
  owner_id: 'owner-1',
  title: '上海周末散步',
  cities: ['上海'],
  start_date: '2026-07-12',
  end_date: '2026-07-14',
  description: null,
  visibility: 'private',
  resource_version: 1,
  day_count: 3,
  created_at: '2026-07-01T00:00:00Z',
  updated_at: '2026-07-01T00:00:00Z',
}

const sharedPlan: TripPlan = {
  ...ownerPlan,
  id: 'plan-2',
  owner_id: 'owner-2',
  title: '杭州共享之旅',
  cities: ['杭州'],
  start_date: null,
  end_date: null,
  visibility: 'friends',
  day_count: 4,
}

afterEach(cleanup)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.query.data = [ownerPlan, sharedPlan]
  mocks.query.isLoading = false
  mocks.query.isError = false
  mocks.user.avatar_url = null
  vi.mocked(plansApi.create).mockResolvedValue({ data: { data: ownerPlan } } as never)
  vi.mocked(plansApi.delete).mockResolvedValue({} as never)
})

describe('PlansPage route journal', () => {
  it('renders the current uploaded avatar', () => {
    mocks.user.avatar_url = '/uploads/avatar-owner-1.png'
    const view = render(createElement(PlansPage))
    expect(view.getByRole('img', { name: '小林的头像' }).getAttribute('src')).toBe('/uploads/avatar-owner-1.png')
  })

  it('summarizes the ordinary plans in an editorial lead sentence', () => {
    const view = render(createElement(PlansPage))

    expect(view.getByText('2 段旅程已经收好，1 份草稿等你继续。')).toBeTruthy()
    expect(view.getByRole('button', { name: '让 Glorion 帮你规划 说一句想去哪，剩下的交给它' })).toBeTruthy()
  })

  it('renders accessible plan controls and opens a plan', () => {
    const view = render(createElement(PlansPage))

    expect(view.getByRole('region', { name: '规划列表' })).toBeTruthy()
    const openButton = view.getByRole('button', { name: '打开上海周末散步' })
    fireEvent.click(openButton)

    expect(mocks.navigate).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).toHaveBeenCalledWith('/plans/plan-1/edit')
    expect(view.queryByRole('button', { name: '删除规划 杭州共享之旅' })).toBeNull()
    expect(view.getByText('与我共享')).toBeTruthy()
  })

  it('creates a trimmed plan and updates the shared cache', async () => {
    const createdPlan = { ...ownerPlan, id: 'plan-created', title: '南京秋日漫游', cities: ['南京'] }
    vi.mocked(plansApi.create).mockResolvedValue({ data: { data: createdPlan } } as never)
    const view = render(createElement(PlansPage))

    fireEvent.click(view.getByRole('button', { name: '新建规划' }))
    const dialog = view.getByRole('dialog', { name: '创建规划' })
    const confirm = within(dialog).getByRole('button', { name: '创建' })
    expect(confirm.hasAttribute('disabled')).toBe(true)

    fireEvent.change(within(dialog).getByRole('textbox', { name: '规划标题' }), {
      target: { value: '  南京秋日漫游  ' },
    })
    expect(confirm.hasAttribute('disabled')).toBe(false)
    fireEvent.click(confirm)

    await waitFor(() => expect(plansApi.create).toHaveBeenCalledWith({ title: '南京秋日漫游' }))
    expect(mocks.prepend).toHaveBeenCalledWith(createdPlan)
    expect(mocks.showToast).toHaveBeenCalledWith('规划已创建', 'success')
    expect(view.queryByRole('dialog', { name: '创建规划' })).toBeNull()
  })

  it('prevents duplicate create requests while submitting', () => {
    vi.mocked(plansApi.create).mockReturnValue(new Promise(() => {}) as never)
    const view = render(createElement(PlansPage))

    fireEvent.click(view.getByRole('button', { name: '新建规划' }))
    const dialog = view.getByRole('dialog', { name: '创建规划' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: '规划标题' }), {
      target: { value: '南京秋日漫游' },
    })
    const confirm = within(dialog).getByRole('button', { name: '创建' })

    fireEvent.click(confirm)
    fireEvent.click(confirm)

    expect(plansApi.create).toHaveBeenCalledTimes(1)
    expect(confirm.hasAttribute('disabled')).toBe(true)
  })

  it('deletes an owned plan without opening it', async () => {
    const view = render(createElement(PlansPage))

    fireEvent.click(view.getByRole('button', { name: '删除规划 上海周末散步' }))
    expect(mocks.navigate).not.toHaveBeenCalled()
    const dialog = view.getByRole('dialog', { name: '删除规划' })
    expect(within(dialog).getByText(/删除后无法恢复：上海周末散步/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '删除' }))

    await waitFor(() => expect(plansApi.delete).toHaveBeenCalledWith('plan-1'))
    expect(mocks.remove).toHaveBeenCalledWith('plan-1')
    expect(mocks.showToast).toHaveBeenCalledWith('规划已删除', 'success')
  })

  it('prevents duplicate delete requests while submitting', () => {
    vi.mocked(plansApi.delete).mockReturnValue(new Promise(() => {}) as never)
    const view = render(createElement(PlansPage))

    fireEvent.click(view.getByRole('button', { name: '删除规划 上海周末散步' }))
    const dialog = view.getByRole('dialog', { name: '删除规划' })
    const confirm = within(dialog).getByRole('button', { name: '删除' })

    fireEvent.click(confirm)
    fireEvent.click(confirm)

    expect(plansApi.delete).toHaveBeenCalledTimes(1)
    expect(confirm.hasAttribute('disabled')).toBe(true)
  })

  it('traps focus in the modal, closes on Escape, and restores focus', () => {
    const view = render(createElement(PlansPage))
    const trigger = view.getByRole('button', { name: '新建规划' })
    trigger.focus()
    fireEvent.click(trigger)

    const dialog = view.getByRole('dialog', { name: '创建规划' })
    const titleInput = within(dialog).getByRole('textbox', { name: '规划标题' })
    expect(document.activeElement).toBe(titleInput)

    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '取消' }))

    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(view.queryByRole('dialog', { name: '创建规划' })).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})
