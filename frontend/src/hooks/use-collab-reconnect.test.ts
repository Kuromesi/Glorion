// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useCollabReconnect } from './use-collab-reconnect'

describe('useCollabReconnect', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('does not schedule a reconnect while shouldReconnect is false', () => {
    const reconnect = vi.fn()
    renderHook(() => useCollabReconnect(false, reconnect))

    act(() => {
      vi.advanceTimersByTime(60_000)
    })

    expect(reconnect).not.toHaveBeenCalled()
  })

  it('reconnects after the 1s initial delay', () => {
    const reconnect = vi.fn()
    renderHook(() => useCollabReconnect(true, reconnect))

    act(() => {
      vi.advanceTimersByTime(999)
    })
    expect(reconnect).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(reconnect).toHaveBeenCalledTimes(1)
  })

  it('doubles the delay on each retry (exponential backoff)', () => {
    const reconnect = vi.fn()
    const { result } = renderHook(() => useCollabReconnect(true, reconnect))

    // retry 0 -> 1000ms
    act(() => vi.advanceTimersByTime(1000))
    expect(reconnect).toHaveBeenCalledTimes(1)
    expect(result.current.retryCount).toBe(1)

    // retry 1 -> 2000ms
    act(() => vi.advanceTimersByTime(1999))
    expect(reconnect).toHaveBeenCalledTimes(1)
    act(() => vi.advanceTimersByTime(1))
    expect(reconnect).toHaveBeenCalledTimes(2)
    expect(result.current.retryCount).toBe(2)

    // retry 2 -> 4000ms
    act(() => vi.advanceTimersByTime(4000))
    expect(reconnect).toHaveBeenCalledTimes(3)
    expect(result.current.retryCount).toBe(3)
  })

  it('caps the delay at maxDelay', () => {
    const reconnect = vi.fn()
    renderHook(() =>
      useCollabReconnect(true, reconnect, {
        initialDelay: 1000,
        maxDelay: 3000,
        maxRetries: 20,
      }),
    )

    act(() => vi.advanceTimersByTime(1000)) // retry 0 -> 1000
    act(() => vi.advanceTimersByTime(2000)) // retry 1 -> 2000
    act(() => vi.advanceTimersByTime(3000)) // retry 2 -> capped at 3000
    expect(reconnect).toHaveBeenCalledTimes(3)

    // retry 3 must also be capped at 3000, not 8000
    act(() => vi.advanceTimersByTime(2999))
    expect(reconnect).toHaveBeenCalledTimes(3)
    act(() => vi.advanceTimersByTime(1))
    expect(reconnect).toHaveBeenCalledTimes(4)
  })

  it('stops after maxRetries attempts', () => {
    const reconnect = vi.fn()
    const { result } = renderHook(() =>
      useCollabReconnect(true, reconnect, {
        maxRetries: 3,
        initialDelay: 1000,
        maxDelay: 30_000,
      }),
    )

    act(() => vi.advanceTimersByTime(1000)) // 1
    act(() => vi.advanceTimersByTime(2000)) // 2
    act(() => vi.advanceTimersByTime(4000)) // 3
    expect(reconnect).toHaveBeenCalledTimes(3)
    expect(result.current.retryCount).toBe(3)

    // No further attempts once the ceiling is hit.
    act(() => vi.advanceTimersByTime(120_000))
    expect(reconnect).toHaveBeenCalledTimes(3)
  })

  it('defaults to a ceiling of 10 retries', () => {
    const reconnect = vi.fn()
    renderHook(() => useCollabReconnect(true, reconnect))

    // Each attempt is scheduled only after the previous one re-renders, so step
    // through them; 30s clears every delay including the capped ones.
    for (let i = 0; i < 12; i++) {
      act(() => vi.advanceTimersByTime(30_000))
    }
    expect(reconnect).toHaveBeenCalledTimes(10)
  })

  it('reset() clears the retry count so backoff starts over', () => {
    const reconnect = vi.fn()
    const { result } = renderHook(() =>
      useCollabReconnect(true, reconnect, { maxRetries: 3, initialDelay: 1000 }),
    )

    act(() => vi.advanceTimersByTime(1000))
    act(() => vi.advanceTimersByTime(2000))
    expect(result.current.retryCount).toBe(2)

    act(() => {
      result.current.reset()
    })
    expect(result.current.retryCount).toBe(0)

    // Back to the initial 1s delay.
    act(() => vi.advanceTimersByTime(1000))
    expect(reconnect).toHaveBeenCalledTimes(3)
    expect(result.current.retryCount).toBe(1)
  })

  it('cancels a pending reconnect when shouldReconnect becomes false', () => {
    const reconnect = vi.fn()
    const { rerender } = renderHook(
      ({ should }) => useCollabReconnect(should, reconnect),
      { initialProps: { should: true } },
    )

    act(() => vi.advanceTimersByTime(500))
    rerender({ should: false })

    act(() => vi.advanceTimersByTime(60_000))
    expect(reconnect).not.toHaveBeenCalled()
  })
})
