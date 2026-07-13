// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { createElement } from 'react'
import SettingsPage from './SettingsPage'

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  setAuth: vi.fn(),
  logout: vi.fn(),
  toggleMode: vi.fn(),
  setPalette: vi.fn(),
  setDefaultModelCache: vi.fn(),
  user: {
    id: 'user-1',
    email: 'lin@example.com',
    display_name: '小林同学',
    avatar_url: null as string | null,
    role: 'user',
    status: 'active',
    created_at: '2026-07-01T00:00:00Z',
    bio: '喜欢慢慢旅行',
    home_city: '杭州',
  },
}))

vi.mock('react-router-dom', () => ({
  useNavigate: () => mocks.navigate,
  Link: () => null,
}))
vi.mock('../stores/auth-store', () => ({
  useAuthStore: () => ({ user: mocks.user, token: 'token', setAuth: mocks.setAuth, logout: mocks.logout }),
}))
vi.mock('../hooks/use-plans', () => ({ usePlans: () => ({ data: [] }) }))
vi.mock('../hooks/use-ai', () => ({
  useAiModels: () => ({ data: [] }),
  useAiSettings: () => ({ data: undefined }),
  useSetDefaultModelCache: () => mocks.setDefaultModelCache,
}))
vi.mock('../stores/theme-store', () => ({
  useThemeStore: () => ({
    palette: 'warmth',
    mode: 'light',
    setPalette: mocks.setPalette,
    toggleMode: mocks.toggleMode,
  }),
}))
vi.mock('../api/custom-models', () => ({
  customModelsApi: { list: vi.fn().mockResolvedValue({ data: { data: { models: [] } } }) },
}))
vi.mock('../api/auth', () => ({ authApi: { me: vi.fn() } }))
vi.mock('../api/ai', () => ({ aiApi: { updateSettings: vi.fn() } }))
vi.mock('../lib/admin-access', () => ({ canAccessAdmin: () => false }))

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('SettingsPage profile entry', () => {
  it('opens the unified profile editor from the profile card', () => {
    const view = render(createElement(SettingsPage))
    fireEvent.click(view.getByRole('button', { name: '编辑资料' }))
    expect(mocks.navigate).toHaveBeenCalledWith('/profile/edit')
  })

  it('renders the uploaded avatar when one is available', () => {
    mocks.user.avatar_url = '/uploads/avatar-user-1.png'
    const view = render(createElement(SettingsPage))
    expect(view.getByRole('img', { name: '小林同学的头像' }).getAttribute('src')).toBe('/uploads/avatar-user-1.png')
    mocks.user.avatar_url = null
  })
})
