// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useCollabWebSocket } from './use-collab-websocket'

describe('useCollabWebSocket', () => {
  let mockWs: any

  beforeEach(() => {
    mockWs = {
      send: vi.fn(),
      close: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      readyState: WebSocket.OPEN,
    }
    // Must be a real function (not an arrow) so `new WebSocket(...)` can construct it.
    vi.spyOn(globalThis, 'WebSocket').mockImplementation(function () {
      return mockWs
    } as unknown as typeof WebSocket)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const getHandler = (event: string) =>
    mockWs.addEventListener.mock.calls.find((c: any) => c[0] === event)?.[1]

  it('should connect on mount', () => {
    const { result } = renderHook(() => useCollabWebSocket('plan-123', 'token-abc'))
    expect(result.current.connected).toBe(true)
  })

  it('should not put the token in the connection URL', () => {
    renderHook(() => useCollabWebSocket('plan-123', 'token-abc'))
    const url = (WebSocket as unknown as { mock: { calls: any[][] } }).mock.calls[0][0]
    expect(url).toContain('/plans/plan-123/collab')
    expect(url).not.toContain('token')
    expect(url).not.toContain('token-abc')
  })

  it('should send an auth frame first on open', () => {
    mockWs.readyState = WebSocket.CONNECTING
    renderHook(() => useCollabWebSocket('plan-123', 'token-abc'))

    // Nothing sent until the socket opens.
    expect(mockWs.send).not.toHaveBeenCalled()

    act(() => getHandler('open')())
    expect(mockWs.send).toHaveBeenCalledWith(
      JSON.stringify({ type: 'auth', token: 'token-abc' }),
    )
  })

  it('should send message when connected', () => {
    const { result } = renderHook(() => useCollabWebSocket('plan-123', 'token-abc'))
    act(() => {
      result.current.send({ type: 'ping' })
    })
    expect(mockWs.send).toHaveBeenCalledWith(JSON.stringify({ type: 'ping' }))
  })

  it('should call onMessage when message received', () => {
    const onMessage = vi.fn()
    renderHook(() => useCollabWebSocket('plan-123', 'token-abc', { onMessage }))

    const messageHandler = getHandler('message')
    act(() => {
      messageHandler({ data: JSON.stringify({ type: 'init' }) })
    })

    expect(onMessage).toHaveBeenCalledWith({ type: 'init' })
  })

  it('should not throw or call onMessage on malformed JSON', () => {
    const onMessage = vi.fn()
    renderHook(() => useCollabWebSocket('plan-123', 'token-abc', { onMessage }))

    const messageHandler = getHandler('message')
    expect(() => {
      act(() => {
        messageHandler({ data: 'not json {' })
      })
    }).not.toThrow()
    expect(onMessage).not.toHaveBeenCalled()
  })

  it('should not send when socket is not open', () => {
    mockWs.readyState = WebSocket.CLOSED
    const { result } = renderHook(() => useCollabWebSocket('plan-123', 'token-abc'))
    act(() => {
      result.current.send({ type: 'ping' })
    })
    expect(mockWs.send).not.toHaveBeenCalled()
  })

  it('should reflect connection state via open/close events', () => {
    mockWs.readyState = WebSocket.CONNECTING
    const { result } = renderHook(() => useCollabWebSocket('plan-123', 'token-abc'))
    expect(result.current.connected).toBe(false)

    act(() => getHandler('open')())
    expect(result.current.connected).toBe(true)

    act(() => getHandler('close')())
    expect(result.current.connected).toBe(false)
  })

  it('should close the socket on unmount', () => {
    const { unmount } = renderHook(() => useCollabWebSocket('plan-123', 'token-abc'))
    unmount()
    expect(mockWs.close).toHaveBeenCalled()
  })

  it('should reconnect with backoff after an unexpected close', () => {
    vi.useFakeTimers()
    try {
      const { result } = renderHook(() => useCollabWebSocket('plan-123', 'token-abc'))
      expect(WebSocket).toHaveBeenCalledTimes(1)

      // Simulate a dropped connection.
      act(() => getHandler('close')())
      expect(result.current.connected).toBe(false)

      // Nothing happens before the 1s initial delay.
      act(() => vi.advanceTimersByTime(999))
      expect(WebSocket).toHaveBeenCalledTimes(1)

      // A new socket is opened once the delay elapses.
      act(() => vi.advanceTimersByTime(1))
      expect(WebSocket).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('should stop reconnecting after a policy close', () => {
    vi.useFakeTimers()
    try {
      const { result } = renderHook(() => useCollabWebSocket('plan-123', 'token-abc'))

      act(() => getHandler('close')({ code: 1008, reason: 'forbidden' }))

      expect(result.current.connected).toBe(false)
      expect(result.current.terminalCloseReason).toBe('forbidden')
      act(() => vi.advanceTimersByTime(60_000))
      expect(WebSocket).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('should not reconnect after an intentional teardown (unmount)', () => {
    vi.useFakeTimers()
    try {
      const { unmount } = renderHook(() => useCollabWebSocket('plan-123', 'token-abc'))
      expect(WebSocket).toHaveBeenCalledTimes(1)

      unmount()
      act(() => vi.advanceTimersByTime(60_000))
      expect(WebSocket).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('should reset the retry count once reconnected', () => {
    vi.useFakeTimers()
    mockWs.readyState = WebSocket.CONNECTING
    try {
      const { result } = renderHook(() => useCollabWebSocket('plan-123', 'token-abc'))
      act(() => getHandler('open')())
      expect(result.current.connected).toBe(true)

      // Drop, then let the first reconnect attempt fire.
      act(() => getHandler('close')())
      act(() => vi.advanceTimersByTime(1000))
      expect(result.current.retryCount).toBe(1)

      // The reconnected socket reports open -> backoff resets.
      act(() => getHandler('open')())
      expect(result.current.connected).toBe(true)
      expect(result.current.retryCount).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
