// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { createElement } from 'react'
import LoginPage from './LoginPage'

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  setAuth: vi.fn(),
}))

vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }))
vi.mock('../stores/auth-store', () => ({
  useAuthStore: (selector: (state: unknown) => unknown) => selector({ setAuth: mocks.setAuth }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
})

afterEach(cleanup)

describe('LoginPage editorial landing surface', () => {
  it('uses the approved warm editorial hierarchy while preserving email login', () => {
    const view = render(createElement(LoginPage))

    expect(view.getByText('Glorion')).toBeTruthy()
    expect(view.getByRole('heading', { name: '想去哪，说一句就好。' })).toBeTruthy()
    expect(view.getByText('和同行的人一起，把一句念头变成一段真正走得成的旅程。')).toBeTruthy()
    expect(view.getByRole('textbox', { name: '邮箱' })).toBeTruthy()
    expect(view.getByLabelText('密码')).toBeTruthy()
    expect(view.getByRole('button', { name: '登录' })).toBeTruthy()
    expect(document.querySelector('.login-aurora')).toBeNull()
  })

  it('keeps registration available in the same editorial form', () => {
    const view = render(createElement(LoginPage))

    fireEvent.click(view.getByRole('button', { name: '还没有账号？注册' }))

    expect(view.getByRole('textbox', { name: '昵称' })).toBeTruthy()
    expect(view.getByRole('button', { name: '注册' })).toBeTruthy()
    expect(view.getByRole('button', { name: '已有账号？登录' })).toBeTruthy()
  })
})
