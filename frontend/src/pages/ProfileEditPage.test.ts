// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import ProfileEditPage from './ProfileEditPage'
import { usersApi } from '../api/users'

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  updateUser: vi.fn(),
  showToast: vi.fn(),
  setQueryData: vi.fn(),
  invalidateQueries: vi.fn(),
  blocker: {
    state: 'unblocked' as 'unblocked' | 'blocked',
    proceed: vi.fn(),
    reset: vi.fn(),
  },
  user: {
    id: 'user-1',
    email: 'lin@example.com',
    display_name: '小林同学',
    avatar_url: null,
    role: 'user',
    status: 'active',
    created_at: '2026-07-01T00:00:00Z',
    bio: '喜欢慢慢旅行',
    home_city: '杭州',
  },
}))

vi.mock('react-router-dom', () => ({
  useNavigate: () => mocks.navigate,
  useBlocker: () => mocks.blocker,
}))
vi.mock('../stores/auth-store', () => ({
  useAuthStore: (selector: (state: unknown) => unknown) => selector({ user: mocks.user, updateUser: mocks.updateUser }),
}))
vi.mock('../components/toast-context', () => ({ useToast: () => ({ showToast: mocks.showToast }) }))
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ setQueryData: mocks.setQueryData, invalidateQueries: mocks.invalidateQueries }),
}))
vi.mock('../api/users', () => ({ usersApi: { updateMe: vi.fn(), uploadAvatar: vi.fn() } }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.blocker.state = 'unblocked'
  vi.mocked(usersApi.updateMe).mockResolvedValue({ data: { data: mocks.user } } as never)
  vi.mocked(usersApi.uploadAvatar).mockResolvedValue({
    data: { data: { ...mocks.user, avatar_url: '/uploads/avatar-user-1.png' } },
  } as never)
})
afterEach(cleanup)

describe('ProfileEditPage', () => {
  it('initializes supported fields from the current user', () => {
    const view = render(createElement(ProfileEditPage))
    expect((view.getByRole('textbox', { name: '昵称' }) as HTMLInputElement).value).toBe('小林同学')
    expect((view.getByRole('textbox', { name: '个人简介' }) as HTMLTextAreaElement).value).toBe('喜欢慢慢旅行')
    expect((view.getByRole('textbox', { name: '常驻城市' }) as HTMLInputElement).value).toBe('杭州')
    expect(view.getByRole('button', { name: '保存修改' }).hasAttribute('disabled')).toBe(true)
  })

  it('previews and immediately saves a supported avatar image', async () => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:avatar-preview') })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    const view = render(createElement(ProfileEditPage))
    const file = new File(['png'], 'avatar.png', { type: 'image/png' })

    fireEvent.change(view.getByLabelText('上传头像'), { target: { files: [file] } })

    expect(view.getByRole('img', { name: '头像预览' }).getAttribute('src')).toBe('blob:avatar-preview')
    expect(usersApi.uploadAvatar).toHaveBeenCalledWith(file)
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith(
        expect.objectContaining({ avatar_url: '/uploads/avatar-user-1.png' }),
      ),
    )
    expect(mocks.showToast).toHaveBeenCalledWith('头像已更新', 'success')
  })

  it('prevents leaving while an avatar upload is in flight', async () => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:pending-avatar') })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    let resolveUpload: ((value: unknown) => void) | undefined
    vi.mocked(usersApi.uploadAvatar).mockReturnValue(
      new Promise(resolve => {
        resolveUpload = resolve
      }) as never,
    )
    const view = render(createElement(ProfileEditPage))

    fireEvent.change(view.getByLabelText('上传头像'), {
      target: { files: [new File(['png'], 'avatar.png', { type: 'image/png' })] },
    })

    expect(view.getByRole('button', { name: '返回' }).hasAttribute('disabled')).toBe(true)
    expect(view.getByRole('button', { name: '取消' }).hasAttribute('disabled')).toBe(true)
    mocks.blocker.state = 'blocked'
    view.rerender(createElement(ProfileEditPage))
    expect(view.getByRole('dialog', { name: '正在上传头像' })).toBeTruthy()
    expect(view.getByText('头像正在上传，请稍候。')).toBeTruthy()

    resolveUpload?.({ data: { data: { ...mocks.user, avatar_url: '/uploads/avatar-user-1.png' } } })
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalled())
  })

  it('rejects unsupported avatar files before upload', () => {
    const view = render(createElement(ProfileEditPage))
    fireEvent.change(view.getByLabelText('上传头像'), {
      target: { files: [new File(['svg'], 'avatar.svg', { type: 'image/svg+xml' })] },
    })
    expect(view.getByText('请选择 PNG、JPEG 或 WebP 图片')).toBeTruthy()
    expect(usersApi.uploadAvatar).not.toHaveBeenCalled()
  })

  it('restores the previous avatar and hides server details when upload fails', async () => {
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:failed-preview') })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL })
    vi.mocked(usersApi.uploadAvatar).mockRejectedValue(new Error('storage secret detail'))
    const view = render(createElement(ProfileEditPage))

    fireEvent.change(view.getByLabelText('上传头像'), {
      target: { files: [new File(['jpeg'], 'avatar.jpg', { type: 'image/jpeg' })] },
    })

    await waitFor(() => expect(view.getByText('头像上传失败，请稍后重试')).toBeTruthy())
    expect(view.queryByRole('img', { name: '头像预览' })).toBeNull()
    expect(view.queryByText('storage secret detail')).toBeNull()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:failed-preview')
  })

  it('shows inline validation and does not submit an empty display name', () => {
    const view = render(createElement(ProfileEditPage))
    fireEvent.change(view.getByRole('textbox', { name: '昵称' }), { target: { value: '   ' } })
    fireEvent.click(view.getByRole('button', { name: '保存修改' }))
    expect(view.getByText('请输入昵称')).toBeTruthy()
    expect(usersApi.updateMe).not.toHaveBeenCalled()
  })

  it('saves normalized fields once and synchronizes local profile state', async () => {
    let resolveUpdate: ((value: unknown) => void) | undefined
    vi.mocked(usersApi.updateMe).mockReturnValue(
      new Promise(resolve => {
        resolveUpdate = resolve
      }) as never,
    )
    const updated = { ...mocks.user, display_name: '林知遥', bio: '沿着海岸慢慢走', home_city: '厦门' }
    const view = render(createElement(ProfileEditPage))
    fireEvent.change(view.getByRole('textbox', { name: '昵称' }), { target: { value: '  林知遥  ' } })
    fireEvent.change(view.getByRole('textbox', { name: '个人简介' }), { target: { value: '  沿着海岸慢慢走  ' } })
    fireEvent.change(view.getByRole('textbox', { name: '常驻城市' }), { target: { value: ' 厦门 ' } })
    const save = view.getByRole('button', { name: '保存修改' })
    fireEvent.click(save)
    fireEvent.click(save)
    expect(usersApi.updateMe).toHaveBeenCalledTimes(1)
    expect(usersApi.updateMe).toHaveBeenCalledWith({ display_name: '林知遥', bio: '沿着海岸慢慢走', home_city: '厦门' })
    expect(save.hasAttribute('disabled')).toBe(true)
    expect(view.getByRole('button', { name: '返回' }).hasAttribute('disabled')).toBe(true)
    expect(view.getByRole('button', { name: '取消' }).hasAttribute('disabled')).toBe(true)

    mocks.blocker.state = 'blocked'
    view.rerender(createElement(ProfileEditPage))
    const savingDialog = view.getByRole('dialog', { name: '正在保存' })
    expect(within(savingDialog).queryByRole('button', { name: '放弃修改' })).toBeNull()
    fireEvent.click(within(savingDialog).getByRole('button', { name: '继续等待' }))
    expect(mocks.blocker.reset).toHaveBeenCalledTimes(1)
    mocks.blocker.state = 'unblocked'
    view.rerender(createElement(ProfileEditPage))

    resolveUpdate?.({ data: { data: updated } })
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith(updated))
    expect(mocks.setQueryData).toHaveBeenCalled()
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['user-profile', 'user-1'] })
    expect(mocks.showToast).toHaveBeenCalledWith('资料已更新', 'success')
    expect(mocks.navigate).toHaveBeenCalledWith(-1)
  })

  it('keeps form values and shows a safe message when saving fails', async () => {
    vi.mocked(usersApi.updateMe).mockRejectedValue(new Error('database secret detail'))
    const view = render(createElement(ProfileEditPage))
    const name = view.getByRole('textbox', { name: '昵称' }) as HTMLInputElement
    fireEvent.change(name, { target: { value: '林知遥' } })
    fireEvent.click(view.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(mocks.showToast).toHaveBeenCalledWith('保存失败，请稍后重试', 'error'))
    expect(name.value).toBe('林知遥')
    expect(view.queryByText('database secret detail')).toBeNull()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('finishes a blocked navigation once an in-flight save succeeds', async () => {
    let resolveUpdate: ((value: unknown) => void) | undefined
    vi.mocked(usersApi.updateMe).mockReturnValue(
      new Promise(resolve => {
        resolveUpdate = resolve
      }) as never,
    )
    const updated = { ...mocks.user, home_city: '上海' }
    const view = render(createElement(ProfileEditPage))
    fireEvent.change(view.getByRole('textbox', { name: '常驻城市' }), { target: { value: '上海' } })
    fireEvent.click(view.getByRole('button', { name: '保存修改' }))
    mocks.blocker.state = 'blocked'
    view.rerender(createElement(ProfileEditPage))
    expect(view.getByRole('dialog', { name: '正在保存' })).toBeTruthy()

    resolveUpdate?.({ data: { data: updated } })
    await waitFor(() => expect(mocks.blocker.proceed).toHaveBeenCalledTimes(1))
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('does not run local success side effects after the page unmounts', async () => {
    let resolveUpdate: ((value: unknown) => void) | undefined
    vi.mocked(usersApi.updateMe).mockReturnValue(
      new Promise(resolve => {
        resolveUpdate = resolve
      }) as never,
    )
    const view = render(createElement(ProfileEditPage))
    fireEvent.change(view.getByRole('textbox', { name: '常驻城市' }), { target: { value: '上海' } })
    fireEvent.click(view.getByRole('button', { name: '保存修改' }))
    view.unmount()

    await act(async () => {
      resolveUpdate?.({ data: { data: { ...mocks.user, home_city: '上海' } } })
      await Promise.resolve()
    })
    expect(mocks.updateUser).not.toHaveBeenCalled()
    expect(mocks.showToast).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('uses the router blocker as the single confirmation source for page controls', () => {
    const view = render(createElement(ProfileEditPage))
    fireEvent.change(view.getByRole('textbox', { name: '常驻城市' }), { target: { value: '上海' } })
    fireEvent.click(view.getByRole('button', { name: '取消' }))
    expect(mocks.navigate).toHaveBeenCalledWith(-1)
    mocks.blocker.state = 'blocked'
    view.rerender(createElement(ProfileEditPage))

    const dialog = view.getByRole('dialog', { name: '放弃修改' })
    fireEvent.click(within(dialog).getByRole('button', { name: '继续编辑' }))
    expect(mocks.blocker.reset).toHaveBeenCalledTimes(1)

    mocks.blocker.state = 'blocked'
    view.rerender(createElement(ProfileEditPage))
    fireEvent.click(within(view.getByRole('dialog', { name: '放弃修改' })).getByRole('button', { name: '放弃修改' }))
    expect(mocks.blocker.proceed).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).toHaveBeenCalledTimes(1)
  })

  it('uses the same discard dialog for a blocked router navigation', () => {
    const view = render(createElement(ProfileEditPage))
    fireEvent.change(view.getByRole('textbox', { name: '常驻城市' }), { target: { value: '上海' } })
    mocks.blocker.state = 'blocked'
    view.rerender(createElement(ProfileEditPage))

    const dialog = view.getByRole('dialog', { name: '放弃修改' })
    fireEvent.click(within(dialog).getByRole('button', { name: '继续编辑' }))
    expect(mocks.blocker.reset).toHaveBeenCalledTimes(1)

    mocks.blocker.state = 'blocked'
    view.rerender(createElement(ProfileEditPage))
    fireEvent.click(within(view.getByRole('dialog', { name: '放弃修改' })).getByRole('button', { name: '放弃修改' }))
    expect(mocks.blocker.proceed).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).not.toHaveBeenCalled()
  })
})
