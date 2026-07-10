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
})
