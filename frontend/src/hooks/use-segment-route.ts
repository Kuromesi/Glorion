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

export function useSegmentRoute(planId: string, fromId: string, toId: string, mode: RouteMode) {
  const key = keyOf(planId, fromId, toId, mode)
  const [data, setData] = useState<RouteCalculationResult | null>(() => cache.get(key) ?? null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    const cached = cache.get(key)
    if (cached) {
      setData(cached)
      setError(false)
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    setError(false)
    routesApi
      .segment(planId, { from_point_id: fromId, to_point_id: toId, mode })
      .then(res => {
        if (!alive) return
        const result = res.data.data
        cache.set(key, result)
        setData(result)
      })
      .catch(() => {
        if (alive) setError(true)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [key, planId, fromId, toId, mode, nonce])

  const retry = useCallback(() => {
    cache.delete(key)
    setNonce(n => n + 1)
  }, [key])

  return { data, loading, error, retry }
}
