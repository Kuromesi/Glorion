import { describe, it, expect, vi, beforeEach } from 'vitest'

const poiDetail = vi.fn()
vi.mock('./map', () => ({ mapApi: { poiDetail: (id: string) => poiDetail(id) } }))

import { fetchPoiDetail, getCachedPoiDetail, __resetPoiCache } from './poi-detail-cache'

const sample = {
  poi_id: 'p1',
  name: 'A',
  address: '',
  longitude: 0,
  latitude: 0,
  city: '',
  type_name: '',
  tel: null,
  rating: 4.6,
  cost: 85,
  open_time: null,
  photos: [],
}

describe('poi-detail-cache', () => {
  beforeEach(() => {
    __resetPoiCache()
    poiDetail.mockReset()
    poiDetail.mockResolvedValue({ data: { data: sample } })
  })

  it('caches after first fetch', async () => {
    await fetchPoiDetail('p1')
    await fetchPoiDetail('p1')
    expect(poiDetail).toHaveBeenCalledTimes(1)
    expect(getCachedPoiDetail('p1')?.rating).toBe(4.6)
  })

  it('dedupes concurrent in-flight requests', async () => {
    await Promise.all([fetchPoiDetail('p1'), fetchPoiDetail('p1'), fetchPoiDetail('p1')])
    expect(poiDetail).toHaveBeenCalledTimes(1)
  })

  it('returns null from cache before fetch', () => {
    expect(getCachedPoiDetail('p1')).toBeNull()
  })
})
