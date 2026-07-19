import { useEffect, useState } from 'react'
import { fetchPoiDetail, getCachedPoiDetail } from '../api/poi-detail-cache'
import type { PoiDetail } from '../api/map'

/**
 * 读一个 poi 的详情：命中缓存立即返回；否则后台拉取，到达后 setState。
 * poiId 为空（手动点）时不请求，detail 保持 null。
 */
export function usePoiDetail(poiId: string | null | undefined): { detail: PoiDetail | null; loading: boolean } {
  const [detail, setDetail] = useState<PoiDetail | null>(() => (poiId ? getCachedPoiDetail(poiId) : null))
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!poiId) {
      setDetail(null)
      return
    }
    const cached = getCachedPoiDetail(poiId)
    if (cached) {
      setDetail(cached)
      return
    }
    let alive = true
    setLoading(true)
    fetchPoiDetail(poiId)
      .then(d => {
        if (alive) setDetail(d)
      })
      .catch(() => {
        // Leave detail null; without this the promise rejects unhandled and loading
        // never clears, pinning PointDetailSheet on "加载详情…" forever.
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [poiId])

  return { detail, loading }
}
