// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { createElement } from 'react'
import TabBar from './TabBar'

const navigate = vi.fn()

vi.mock('react-router-dom', () => ({
  useNavigate: () => navigate,
  useLocation: () => ({ pathname: '/friends' }),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('TabBar friends destination', () => {
  it('renders three equal destinations with friends active', () => {
    const view = render(createElement(TabBar))

    expect(view.getAllByRole('button')).toHaveLength(3)
    expect(view.getByRole('button', { name: '搭子' }).getAttribute('aria-current')).toBe('page')
    expect(view.container.querySelector<HTMLElement>('[aria-hidden="true"]')?.style.width).toContain('0.333')
  })

  it('navigates to the friends top-level route', () => {
    const view = render(createElement(TabBar))

    fireEvent.click(view.getByRole('button', { name: '搭子' }))
    expect(navigate).toHaveBeenCalledWith('/friends')
  })
})
