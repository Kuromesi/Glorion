// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodeFriendCodeImage, startFriendCodeScanner } from './friend-code-scanner'

const decodeFromStream = vi.fn()
const decodeFromImageUrl = vi.fn()
const decoderStop = vi.fn()

vi.mock('@zxing/browser', () => ({
  BrowserQRCodeReader: class {
    decodeFromStream = decodeFromStream
    decodeFromImageUrl = decodeFromImageUrl
  },
}))

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('startFriendCodeScanner', () => {
  it('requests the rear camera and releases every track once', async () => {
    const trackStops = [vi.fn(), vi.fn()]
    const stream = { getTracks: () => trackStops.map(stop => ({ stop })) } as unknown as MediaStream
    const getUserMedia = vi.fn().mockResolvedValue(stream)
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
    decodeFromStream.mockResolvedValue({ stop: decoderStop })
    const video = document.createElement('video')
    video.srcObject = stream

    const controls = await startFriendCodeScanner(video, vi.fn())
    controls.stop()
    controls.stop()

    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: { facingMode: { ideal: 'environment' } },
    })
    expect(decoderStop).toHaveBeenCalledTimes(1)
    expect(trackStops[0]).toHaveBeenCalledTimes(1)
    expect(trackStops[1]).toHaveBeenCalledTimes(1)
    expect(video.srcObject).toBeNull()
  })

  it('releases the stream when decoder startup fails', async () => {
    const stop = vi.fn()
    const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    })
    decodeFromStream.mockRejectedValue(new Error('video failed'))

    await expect(startFriendCodeScanner(document.createElement('video'), vi.fn())).rejects.toThrow('video failed')
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('decodes a local image URL and always revokes it', async () => {
    const revokeObjectURL = vi.fn()
    const createObjectURL = vi.fn().mockReturnValue('blob:friend-code')
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })
    const getText = vi.fn().mockReturnValue('ABCD2345')
    decodeFromImageUrl.mockResolvedValue({ getText })

    await expect(decodeFriendCodeImage(new File(['qr'], 'qr.png', { type: 'image/png' }))).resolves.toBe('ABCD2345')
    expect(decodeFromImageUrl).toHaveBeenCalledWith('blob:friend-code')
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:friend-code')
  })

  it('rejects images with unsafe pixel dimensions before decoding', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 9000, height: 4000, close }))

    await expect(decodeFriendCodeImage(new File(['image'], 'huge.png', { type: 'image/png' }))).rejects.toMatchObject({
      name: 'ImageTooLargeError',
    })
    expect(decodeFromImageUrl).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledTimes(1)
  })
})
