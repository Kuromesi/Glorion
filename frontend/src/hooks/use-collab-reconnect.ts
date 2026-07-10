import { useCallback, useEffect, useRef, useState } from 'react'

interface UseCollabReconnectOptions {
  /** Give up after this many failed attempts. Default 10. */
  maxRetries?: number
  /** Delay before the first retry, in ms. Doubles each attempt. Default 1000. */
  initialDelay?: number
  /** Upper bound on the backoff delay, in ms. Default 30000. */
  maxDelay?: number
}

/**
 * Drives automatic reconnection with exponential backoff.
 *
 * While `shouldReconnect` is true and the retry ceiling hasn't been hit, it
 * schedules `reconnect()` after a delay that starts at `initialDelay` and
 * doubles on every attempt (1s, 2s, 4s, ...) up to `maxDelay`. Each fired
 * attempt bumps `retryCount`, which in turn schedules the next, longer wait.
 *
 * The caller flips `shouldReconnect` to false once a connection is
 * re-established, which cancels any pending attempt, and calls `reset()` to
 * clear `retryCount` so the next drop starts backoff from scratch.
 */
export function useCollabReconnect(
  shouldReconnect: boolean,
  reconnect: () => void,
  options: UseCollabReconnectOptions = {},
) {
  const { maxRetries = 10, initialDelay = 1000, maxDelay = 30_000 } = options
  const [retryCount, setRetryCount] = useState(0)

  // Hold `reconnect` in a ref so a fresh callback identity from the caller
  // doesn't cancel and reschedule the in-flight timer (which would reset the
  // backoff delay). Only `retryCount` and `shouldReconnect` should drive that.
  const reconnectRef = useRef(reconnect)
  useEffect(() => {
    reconnectRef.current = reconnect
  }, [reconnect])

  useEffect(() => {
    if (!shouldReconnect || retryCount >= maxRetries) return

    const delay = Math.min(initialDelay * 2 ** retryCount, maxDelay)
    const timer = setTimeout(() => {
      reconnectRef.current()
      setRetryCount(prev => prev + 1)
    }, delay)

    return () => clearTimeout(timer)
  }, [shouldReconnect, retryCount, maxRetries, initialDelay, maxDelay])

  const reset = useCallback(() => {
    setRetryCount(0)
  }, [])

  return { retryCount, reset }
}
