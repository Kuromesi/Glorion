import { mapApi, type PoiDetail } from './map'

const cache = new Map<string, PoiDetail>()
const inflight = new Map<string, Promise<PoiDetail | null>>()

// Cap concurrent upstream POI lookups. A candidate card renders one PoiRatingTag
// per point, so an 8-point plan would otherwise fire 8 requests at once and trip
// AMap's per-second QPS limit (surfacing as 429s). A small gate smooths the burst;
// cache hits and inflight dedup below never consume a slot.
const MAX_CONCURRENT = 3
let active = 0
const waiters: Array<() => void> = []

function acquireSlot(): Promise<void> {
  if (active < MAX_CONCURRENT) {
    active += 1
    return Promise.resolve()
  }
  return new Promise<void>(resolve => {
    waiters.push(() => {
      active += 1
      resolve()
    })
  })
}

function releaseSlot() {
  active -= 1
  waiters.shift()?.()
}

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

  const p = acquireSlot()
    .then(() => mapApi.poiDetail(poiId))
    .then(({ data }) => {
      cache.set(poiId, data.data)
      return data.data
    })
    .catch(() => null)
    .finally(() => {
      releaseSlot()
      inflight.delete(poiId)
    })

  inflight.set(poiId, p)
  return p
}

/** 仅测试用 */
export function __resetPoiCache() {
  cache.clear()
  inflight.clear()
  active = 0
  waiters.length = 0
}
