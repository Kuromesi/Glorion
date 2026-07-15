// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { createElement } from 'react'
import TabBar from './TabBar'

const navigate = vi.fn()

vi.mock('react-router-dom', () => ({
  useNavigate: () => navigate,
  useLocation: () => ({ pathname: '/friends' }),
}))

// TabBar reads pending requests to show the 搭子 badge; mock the query hook so
// the component renders without a QueryClientProvider.
let mockRequests: unknown[] = []
vi.mock('../hooks/use-friends', () => ({
  useFriendRequests: () => ({ data: mockRequests }),
}))

beforeEach(() => {
  mockRequests = []
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('TabBar friends destination', () => {
  it('renders three equal destinations with friends active', () => {
    const view = render(createElement(TabBar))

    expect(view.getAllByRole('button')).toHaveLength(3)
    expect(view.getByRole('button', { name: '搭子' }).getAttribute('aria-current')).toBe('page')
    const indicator = view.container.querySelector<HTMLElement>('.tab-nav__indicator')
    expect(indicator?.style.getPropertyValue('--active-index')).toBe('1')
    expect(indicator?.style.getPropertyValue('--tab-count')).toBe('3')
  })

  it('navigates to the friends top-level route', () => {
    const view = render(createElement(TabBar))

    fireEvent.click(view.getByRole('button', { name: '搭子' }))
    expect(navigate).toHaveBeenCalledWith('/friends')
  })
})

describe('TabBar friend-request badge', () => {
  it('shows no badge and a plain label when there are no pending requests', () => {
    const view = render(createElement(TabBar))

    expect(view.queryByRole('button', { name: /个新请求/ })).toBeNull()
    expect(view.getByRole('button', { name: '搭子' })).toBeTruthy()
  })

  it('shows the pending count on the friends tab and exposes it to screen readers', () => {
    mockRequests = [{ id: 'a' }, { id: 'b' }]
    const view = render(createElement(TabBar))

    const friendsTab = view.getByRole('button', { name: '搭子（2 个新请求）' })
    expect(friendsTab.textContent).toContain('2')
  })

  it('caps the badge label at 99+', () => {
    mockRequests = Array.from({ length: 120 }, (_, index) => ({ id: String(index) }))
    const view = render(createElement(TabBar))

    const friendsTab = view.getByRole('button', { name: '搭子（120 个新请求）' })
    expect(friendsTab.textContent).toContain('99+')
  })
})
