// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import ProtectedRoute from './ProtectedRoute'
import { authApi } from '../api/auth'

const mocks = vi.hoisted(() => ({
  state: {} as {
    token: string | null
    user: null
    setAuth: ReturnType<typeof vi.fn>
    logout: ReturnType<typeof vi.fn>
  },
}))

vi.mock('../stores/auth-store', () => ({
  useAuthStore: (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
}))

vi.mock('../api/auth', () => ({
  authApi: { me: vi.fn() },
}))

beforeEach(() => {
  mocks.state = { token: null, user: null, setAuth: vi.fn(), logout: vi.fn() }
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
  sessionStorage.clear()
})

describe('ProtectedRoute', () => {
  it('remembers an invitation URL before redirecting to login', async () => {
    const view = render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/invites/member-1?source=share'] },
        createElement(
          Routes,
          null,
          createElement(Route, {
            path: '/invites/:id',
            element: createElement(ProtectedRoute, null, createElement('div', null, 'invite')),
          }),
          createElement(Route, { path: '/login', element: createElement('div', null, 'login') }),
        ),
      ),
    )

    await waitFor(() => expect(view.getByText('login')).toBeTruthy())
    expect(sessionStorage.getItem('auth_return')).toBe('/invites/member-1?source=share')
  })

  it('restores the user profile after a hard refresh with a stored token', async () => {
    mocks.state.token = 'stored-token'
    const profile = { id: 'user-1', display_name: 'Edge Collaborator' }
    vi.mocked(authApi.me).mockResolvedValue({ data: { data: profile } } as never)

    const view = render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/plans'] },
        createElement(ProtectedRoute, null, createElement('div', null, 'plans')),
      ),
    )

    expect(view.getByText('加载中…')).toBeTruthy()
    await waitFor(() => expect(authApi.me).toHaveBeenCalledOnce())
    expect(mocks.state.setAuth).toHaveBeenCalledWith(profile, 'stored-token')
  })

  it('keeps the session when profile loading fails temporarily', async () => {
    mocks.state.token = 'stored-token'
    vi.mocked(authApi.me).mockRejectedValue(new Error('network down'))

    const view = render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/plans'] },
        createElement(ProtectedRoute, null, createElement('div', null, 'plans')),
      ),
    )

    await waitFor(() => expect(view.getByText('暂时无法加载用户信息')).toBeTruthy())
    expect(mocks.state.logout).not.toHaveBeenCalled()
  })
})
