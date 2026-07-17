import { useCallback, useEffect, useState } from 'react'
import { routesApi, type RouteCalculationResult } from '../api/routes'
import type { RouteMode } from '../utils/constants'

const cache = new Map<string, RouteCalculationResult>()
const keyOf = (planId: string, fromId: string, toId: string, mode: RouteMode) =>
  `${planId}|${fromId}|${toId}|${mode}`

/** Test-only: reset the module-level session cache. */
export function __clearSegmentCache() {
  cache.clear()
}

interface SegmentState {
  key: string
  data: RouteCalculationResult | null
  loading: boolean
  error: boolean
}

function initialState(key: string): SegmentState {
  const cached = cache.get(key) ?? null
  return { key, data: cached, loading: cached === null, error: false }
}

export function useSegmentRoute(planId: string, fromId: string, toId: string, mode: RouteMode) {
  const key = keyOf(planId, fromId, toId, mode)
  const [state, setState] = useState<SegmentState>(() => initialState(key))
  const [nonce, setNonce] = useState(0)

  // Reset synchronously when the segment/mode changes. Without this the first render
  // after `key` changes would paint the previous segment's data with loading:false
  // (the prior fetch's finally reset it), flashing a stale duration/transit diagram.
  if (state.key !== key) {
    setState(initialState(key))
  }

  useEffect(() => {
    const cached = cache.get(key)
    if (cached) {
      setState({ key, data: cached, loading: false, error: false })
      return
    }
    let alive = true
    setState({ key, data: null, loading: true, error: false })
    routesApi
      .segment(planId, { from_point_id: fromId, to_point_id: toId, mode })
      .then(res => {
        if (!alive) return
        const result = res.data.data
        cache.set(key, result)
        setState({ key, data: result, loading: false, error: false })
      })
      .catch(() => {
        if (alive) setState({ key, data: null, loading: false, error: true })
      })
    return () => {
      alive = false
    }
    // planId/fromId/toId/mode are all encoded in `key` (kept in deps for exhaustive-deps);
    // `nonce` bumps to force a retry refetch.
  }, [key, planId, fromId, toId, mode, nonce])

  const retry = useCallback(() => {
    cache.delete(key)
    setNonce(n => n + 1)
  }, [key])

  return { data: state.data, loading: state.loading, error: state.error, retry }
}
