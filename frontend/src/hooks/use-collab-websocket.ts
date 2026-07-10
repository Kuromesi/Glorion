import { useCallback, useEffect, useRef, useState } from 'react'
import { useCollabReconnect } from './use-collab-reconnect'

interface UseCollabWebSocketOptions {
  /** Called with the parsed JSON payload of every incoming message. */
  onMessage?: (data: any) => void
}

/**
 * Manages the WebSocket connection to a plan's collaborative-editing room.
 *
 * Lifecycle: connects on mount, disconnects on unmount, and reconnects when
 * `planId` or `token` change. When the socket drops unexpectedly it reconnects
 * automatically with exponential backoff (see `useCollabReconnect`): the close
 * flips `shouldReconnect` on, and a successful open flips it back off and resets
 * the backoff. `retryCount` surfaces the current attempt for UI (e.g. a
 * "reconnecting…" indicator).
 *
 * The collab endpoint lives at `/plans/{planId}/collab`, which is not under
 * `/api`, so it is not covered by the Vite dev proxy or the current nginx
 * config (flagged in the Task 5 review). The URL is derived from the current
 * origin so it uses `wss://` automatically when the app is served over HTTPS.
 *
 * Authentication: the JWT is NOT placed in the URL (it would leak into proxy /
 * WAF / browser-history logs). Instead the token is sent as the first frame —
 * an `{ type: 'auth', token }` message — immediately on `open`, before any other
 * message. The server verifies it within a short timeout or closes the socket.
 */
export function useCollabWebSocket(
  planId: string,
  token: string,
  options: UseCollabWebSocketOptions = {},
) {
  const { onMessage } = options
  const wsRef = useRef<WebSocket | null>(null)
  // Tears down the current socket (detaching listeners first so its close is
  // silent), so an intentional teardown never looks like a drop to reconnect.
  const teardownRef = useRef<(() => void) | null>(null)
  const [connected, setConnected] = useState(false)
  const [shouldReconnect, setShouldReconnect] = useState(false)
  const [terminalCloseReason, setTerminalCloseReason] = useState<string | null>(null)

  // Keep the latest callback in a ref so an inline `onMessage` from the caller
  // doesn't force `connect` to change identity and reconnect every render.
  const onMessageRef = useRef(onMessage)
  useEffect(() => {
    onMessageRef.current = onMessage
  }, [onMessage])

  const connect = useCallback(() => {
    // Drop any existing socket before opening a new one (reconnect reuses this).
    teardownRef.current?.()

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsUrl = `${proto}//${window.location.host}/plans/${planId}/collab`
    const ws = new WebSocket(wsUrl)
    wsRef.current = ws

    // A mocked/already-open socket won't emit 'open', so seed state from readyState.
    setConnected(ws.readyState === WebSocket.OPEN)

    const handleOpen = () => {
      // Authenticate first: the token rides in the opening frame, never the URL.
      // This must precede any other outbound message.
      ws.send(JSON.stringify({ type: 'auth', token }))
      setConnected(true)
      setShouldReconnect(false)
    }
    const handleClose = (event?: CloseEvent) => {
      setConnected(false)
      if (event?.code === 1008) {
        setTerminalCloseReason(event.reason || 'forbidden')
        setShouldReconnect(false)
        return
      }
      setShouldReconnect(true)
    }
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

    teardownRef.current = () => {
      ws.removeEventListener('open', handleOpen)
      ws.removeEventListener('close', handleClose)
      ws.removeEventListener('message', handleMessage)
      ws.close()
      teardownRef.current = null
    }
  }, [planId, token])

  useEffect(() => {
    setTerminalCloseReason(null)
    connect()
    return () => {
      teardownRef.current?.()
      wsRef.current = null
    }
  }, [connect, planId, token])

  // Only drive reconnection while we're actually down; a live socket must never
  // schedule an attempt.
  const { retryCount, reset: resetReconnect } = useCollabReconnect(
    shouldReconnect && !connected,
    connect,
  )

  // Reset the backoff once a connection is (re-)established.
  useEffect(() => {
    if (connected) resetReconnect()
  }, [connected, resetReconnect])

  const send = useCallback((message: unknown) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(message))
    }
  }, [])

  // `reconnect` tears down the live socket and opens a fresh one, which makes the
  // server replay a full `init`. Used to reconcile after an out-of-band REST batch
  // (e.g. AI adopt-plan) that the op stream never saw.
  return { connected, send, retryCount, reconnect: connect, terminalCloseReason }
}
