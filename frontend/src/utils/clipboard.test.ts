// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyToClipboard } from './clipboard'

/** jsdom does not implement document.execCommand, so install a mock for it and
 *  return the spy. Cleaned up in afterEach. */
function mockExecCommand(result: boolean) {
  const exec = vi.fn().mockReturnValue(result)
  ;(document as unknown as { execCommand: unknown }).execCommand = exec
  return exec
}

describe('copyToClipboard', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    delete (document as unknown as { execCommand?: unknown }).execCommand
  })

  it('uses navigator.clipboard when available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await expect(copyToClipboard('hello')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('hello')
  })

  it('falls back to execCommand when clipboard API is missing (insecure context)', async () => {
    vi.stubGlobal('navigator', {})
    const exec = mockExecCommand(true)
    await expect(copyToClipboard('hello')).resolves.toBe(true)
    expect(exec).toHaveBeenCalledWith('copy')
  })

  it('falls back to execCommand when clipboard.writeText rejects', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const exec = mockExecCommand(true)
    await expect(copyToClipboard('hello')).resolves.toBe(true)
    expect(exec).toHaveBeenCalledWith('copy')
  })

  it('returns false when both paths fail', async () => {
    vi.stubGlobal('navigator', {})
    mockExecCommand(false)
    await expect(copyToClipboard('hello')).resolves.toBe(false)
  })

  it('cleans up the temporary textarea', async () => {
    vi.stubGlobal('navigator', {})
    mockExecCommand(true)
    await copyToClipboard('hello')
    expect(document.querySelector('textarea')).toBeNull()
  })
})
