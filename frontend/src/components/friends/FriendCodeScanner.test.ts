// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import FriendCodeScanner from './FriendCodeScanner'
import { decodeFriendCodeImage, startFriendCodeScanner } from './friend-code-scanner'

vi.mock('./friend-code-scanner', () => ({ startFriendCodeScanner: vi.fn(), decodeFriendCodeImage: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('FriendCodeScanner', () => {
  it('starts the rear camera on demand and returns the first valid code once', async () => {
    const stop = vi.fn()
    let scan: ((value: string) => void) | undefined
    vi.mocked(startFriendCodeScanner).mockImplementation(async (_video, onResult) => {
      scan = onResult
      return { stop }
    })
    const onScan = vi.fn()
    const view = render(createElement(FriendCodeScanner, { onScan, expectedOrigin: 'https://glorion.test' }))

    fireEvent.click(view.getByRole('button', { name: '打开相机扫码' }))
    await view.findByText('将搭子二维码放入框内')
    act(() => {
      scan?.('https://glorion.test/friends#code=ABCD2345')
      scan?.('https://glorion.test/friends#code=ABCD2345')
    })

    expect(onScan).toHaveBeenCalledTimes(1)
    expect(onScan).toHaveBeenCalledWith('ABCD2345')
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('keeps scanning after an invalid QR code', async () => {
    let scan: ((value: string) => void) | undefined
    vi.mocked(startFriendCodeScanner).mockImplementation(async (_video, onResult) => {
      scan = onResult
      return { stop: vi.fn() }
    })
    const onScan = vi.fn()
    const view = render(createElement(FriendCodeScanner, { onScan, expectedOrigin: 'https://glorion.test' }))

    fireEvent.click(view.getByRole('button', { name: '打开相机扫码' }))
    await view.findByText('将搭子二维码放入框内')
    act(() => scan?.('https://example.com/not-a-friend-code'))

    expect(onScan).not.toHaveBeenCalled()
    expect(view.getByText('没有识别到有效的搭子码，请对准搭子二维码')).toBeTruthy()
  })

  it('stops the camera when unmounted', async () => {
    const stop = vi.fn()
    vi.mocked(startFriendCodeScanner).mockResolvedValue({ stop })
    const view = render(createElement(FriendCodeScanner, { onScan: vi.fn(), expectedOrigin: 'https://glorion.test' }))

    fireEvent.click(view.getByRole('button', { name: '打开相机扫码' }))
    await waitFor(() => expect(startFriendCodeScanner).toHaveBeenCalledTimes(1))
    view.unmount()

    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('stops the camera when the user closes it', async () => {
    const stop = vi.fn()
    vi.mocked(startFriendCodeScanner).mockResolvedValue({ stop })
    const view = render(createElement(FriendCodeScanner, { onScan: vi.fn() }))

    fireEvent.click(view.getByRole('button', { name: '打开相机扫码' }))
    await view.findByText('将搭子二维码放入框内')
    fireEvent.click(view.getByRole('button', { name: '停止扫码' }))

    expect(stop).toHaveBeenCalledTimes(1)
    expect(view.getByRole('button', { name: '打开相机扫码' })).toBeTruthy()
  })

  it('shows a retry action when camera permission is denied', async () => {
    vi.mocked(startFriendCodeScanner).mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
    const view = render(createElement(FriendCodeScanner, { onScan: vi.fn(), expectedOrigin: 'https://glorion.test' }))

    fireEvent.click(view.getByRole('button', { name: '打开相机扫码' }))

    expect((await view.findByRole('alert')).textContent).toContain('没有相机权限')
    fireEvent.click(view.getByRole('button', { name: '重新打开相机' }))
    await waitFor(() => expect(startFriendCodeScanner).toHaveBeenCalledTimes(2))
  })

  it('decodes an uploaded QR image and returns its friend code', async () => {
    vi.mocked(decodeFriendCodeImage).mockResolvedValue('https://glorion.test/friends#code=ABCD2345')
    const onScan = vi.fn()
    const view = render(createElement(FriendCodeScanner, { onScan, expectedOrigin: 'https://glorion.test' }))
    const file = new File(['qr'], 'friend-code.png', { type: 'image/png' })

    fireEvent.change(view.getByLabelText('从相册选择搭子二维码'), { target: { files: [file] } })

    await waitFor(() => expect(decodeFriendCodeImage).toHaveBeenCalledWith(file))
    await waitFor(() => expect(onScan).toHaveBeenCalledWith('ABCD2345'))
  })

  it('rejects non-image files without decoding them', () => {
    const view = render(createElement(FriendCodeScanner, { onScan: vi.fn() }))
    const file = new File(['not an image'], 'payload.txt', { type: 'text/plain' })

    fireEvent.change(view.getByLabelText('从相册选择搭子二维码'), { target: { files: [file] } })

    expect(decodeFriendCodeImage).not.toHaveBeenCalled()
    expect(view.getByRole('alert').textContent).toContain('PNG、JPEG 或 WebP')
  })

  it('stops an active camera before rejecting an invalid image', async () => {
    const stop = vi.fn()
    vi.mocked(startFriendCodeScanner).mockResolvedValue({ stop })
    const view = render(createElement(FriendCodeScanner, { onScan: vi.fn() }))
    fireEvent.click(view.getByRole('button', { name: '打开相机扫码' }))
    await view.findByText('将搭子二维码放入框内')

    fireEvent.change(view.getByLabelText('从相册选择搭子二维码'), {
      target: { files: [new File(['bad'], 'bad.txt', { type: 'text/plain' })] },
    })

    expect(stop).toHaveBeenCalledTimes(1)
    expect(view.getByRole('alert')).toBeTruthy()
  })

  it('ignores a stale camera result after an image is selected', async () => {
    let scan: ((value: string) => void) | undefined
    vi.mocked(startFriendCodeScanner).mockImplementation(async (_video, onResult) => {
      scan = onResult
      return { stop: vi.fn() }
    })
    let resolveImage: ((value: string) => void) | undefined
    vi.mocked(decodeFriendCodeImage).mockImplementation(
      () =>
        new Promise(resolve => {
          resolveImage = resolve
        }),
    )
    const onScan = vi.fn()
    const view = render(createElement(FriendCodeScanner, { onScan, expectedOrigin: 'https://glorion.test' }))
    fireEvent.click(view.getByRole('button', { name: '打开相机扫码' }))
    await view.findByText('将搭子二维码放入框内')
    fireEvent.change(view.getByLabelText('从相册选择搭子二维码'), {
      target: { files: [new File(['qr'], 'qr.png', { type: 'image/png' })] },
    })

    act(() => scan?.('https://glorion.test/friends#code=JKLMNPQR'))
    expect(onScan).not.toHaveBeenCalled()
    resolveImage?.('https://glorion.test/friends#code=ABCD2345')
    await waitFor(() => expect(onScan).toHaveBeenCalledWith('ABCD2345'))
  })

  it('shows a useful error when the selected image has no valid friend code', async () => {
    vi.mocked(decodeFriendCodeImage).mockResolvedValue('not-a-friend-code')
    const view = render(createElement(FriendCodeScanner, { onScan: vi.fn() }))
    const file = new File(['photo'], 'photo.jpg', { type: 'image/jpeg' })

    fireEvent.change(view.getByLabelText('从相册选择搭子二维码'), { target: { files: [file] } })

    expect((await view.findByRole('alert')).textContent).toContain('没有识别到有效的搭子码')
  })
})
