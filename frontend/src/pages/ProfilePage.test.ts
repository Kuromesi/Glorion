// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import type { TripPlan, UserProfileView } from '../types/api'

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  params: { userId: 'u-2' } as { userId: string },
  authUser: { id: 'u-1' } as { id: string } | null,
  profile: { data: undefined as UserProfileView | undefined, isLoading: false, isError: false },
  plans: { data: [] as TripPlan[], isLoading: false, isError: false },
}))
vi.mock('react-router-dom', () => ({
  useNavigate: () => mocks.navigate,
  useParams: () => mocks.params,
}))
vi.mock('../hooks/use-profile', () => ({
  useUserProfile: () => mocks.profile,
  useUserPlans: () => mocks.plans,
}))
vi.mock('../stores/auth-store', () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: mocks.authUser }) }))
vi.mock('../components/toast-context', () => ({ useToast: () => ({ showToast: vi.fn() }) }))

function profile(rel: UserProfileView['relation']): UserProfileView {
  return { id: 'u-2', display_name: '林知遥', avatar_url: null, bio: null, home_city: '上海',
    joined_at: '2024-03-01T00:00:00Z', relation: rel, shared_trips: 3,
    stats: { city_count: 12, public_plan_count: 8, total_days: 46 },
    cities: [{ name: '上海', count: 5 }], mutual_friends: [] }
}

afterEach(cleanup)

describe('ProfilePage', () => {
  it('friend 态显示「邀 ta 一起」', async () => {
    mocks.profile.data = profile('friend')
    const { ProfilePage } = await import('./ProfilePage')
    const view = render(createElement(ProfilePage))
    expect(view.getByRole('button', { name: /邀 ta 一起/ })).toBeTruthy()
  })

  it('self 态显示「编辑资料」', async () => {
    mocks.profile.data = profile('self')
    const { ProfilePage } = await import('./ProfilePage')
    const view = render(createElement(ProfilePage))
    expect(view.getByRole('button', { name: /编辑资料/ })).toBeTruthy()
  })
})
