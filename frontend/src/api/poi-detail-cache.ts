import { mapApi, type PoiDetail } from './map'

const cache = new Map<string, PoiDetail>()
const inflight = new Map<string, Promise<PoiDetail | null>>()

/** 同步读缓存：命中返回，未命中返回 null（不触发请求） */
export function getCachedPoiDetail(poiId: string): PoiDetail | null {
  return cache.get(poiId) ?? null
}

/** 拉取详情：命中缓存直接返回；并发同 id 只发一次请求 */
export function fetchPoiDetail(poiId: string): Promise<PoiDetail | null> {
  if (!poiId) return Promise.resolve(null)
  const cached = cache.get(poiId)
  if (cached) return Promise.resolve(cached)
  const pending = inflight.get(poiId)
  if (pending) return pending

  const p = mapApi
    .poiDetail(poiId)
    .then(({ data }) => {
      cache.set(poiId, data.data)
      return data.data
    })
    .catch(() => null)
    .finally(() => {
      inflight.delete(poiId)
    })

  inflight.set(poiId, p)
  return p
}

/** 仅测试用 */
export function __resetPoiCache() {
  cache.clear()
  inflight.clear()
}
