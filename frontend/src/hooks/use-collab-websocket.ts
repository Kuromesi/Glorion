import { useCallback, useEffect, useRef, useState } from 'react'

interface UseCollabWebSocketOptions {
  /** Called with the parsed JSON payload of every incoming message. */
  onMessage?: (data: any) => void
}

/**
 * Manages the WebSocket connection to a plan's collaborative-editing room.
 *
 * Lifecycle: connects on mount, disconnects on unmount, and reconnects when
 * `planId` or `token` change. Reconnection *after a drop* is intentionally out
 * of scope here — Task 12 adds that on top of this hook.
 *
 * The collab endpoint lives at `/plans/{planId}/collab`, which is not under
 * `/api`, so it is not covered by the Vite dev proxy or the current nginx
 * config (flagged in the Task 5 review). The URL is derived from the current
 * origin so it uses `wss://` automatically when the app is served over HTTPS.
 */
export function useCollabWebSocket(
  planId: string,
  token: string,
  options: UseCollabWebSocketOptions = {},
) {
  const { onMessage } = options
  const wsRef = useRef<WebSocket | null>(null)
  const [connected, setConnected] = useState(false)

  // Keep the latest callback in a ref so an inline `onMessage` from the caller
  // doesn't force the connection effect to tear down and reconnect every render.
  const onMessageRef = useRef(onMessage)
  useEffect(() => {
    onMessageRef.current = onMessage
  }, [onMessage])

  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsUrl = `${proto}//${window.location.host}/plans/${planId}/collab?token=${token}`
    const ws = new WebSocket(wsUrl)
    wsRef.current = ws

    // A mocked/already-open socket won't emit 'open', so seed state from readyState.
    setConnected(ws.readyState === WebSocket.OPEN)

    const handleOpen = () => setConnected(true)
    const handleClose = () => setConnected(false)
    const handleMessage = (event: MessageEvent) => {
      try {
        onMessageRef.current?.(JSON.parse(event.data))
      } catch (err) {
        console.error('Failed to parse collab WebSocket message:', err)
      }
    }

    ws.addEventListener('open', handleOpen)
    ws.addEventListener('close', handleClose)
    ws.addEventListener('message', handleMessage)

    return () => {
      ws.removeEventListener('open', handleOpen)
      ws.removeEventListener('close', handleClose)
      ws.removeEventListener('message', handleMessage)
      ws.close()
      wsRef.current = null
    }
  }, [planId, token])

  const send = useCallback((message: unknown) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(message))
    }
  }, [])

  return { connected, send }
}
