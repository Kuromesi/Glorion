import { describe, it, expect } from 'vitest'
import { buildDayChainConnections, type ChainablePoint } from './plan-connections'

const pt = (id: string, day_index: number, sort_order: number): ChainablePoint => ({ id, day_index, sort_order })

describe('buildDayChainConnections', () => {
  it('chains points within a single day in sort_order', () => {
    const reqs = buildDayChainConnections([pt('a', 1, 1), pt('b', 1, 2), pt('c', 1, 3)])
    expect(reqs).toEqual([
      { from_point_id: 'a', to_point_id: 'b', mode: 'walking' },
      { from_point_id: 'b', to_point_id: 'c', mode: 'walking' },
    ])
  })

  it('does not cross day boundaries', () => {
    const reqs = buildDayChainConnections([pt('a', 1, 1), pt('b', 1, 2), pt('c', 2, 1), pt('d', 2, 2)])
    expect(reqs).toEqual([
      { from_point_id: 'a', to_point_id: 'b', mode: 'walking' },
      { from_point_id: 'c', to_point_id: 'd', mode: 'walking' },
    ])
  })

  it('produces no connection for a day with a single point', () => {
    expect(buildDayChainConnections([pt('solo', 3, 1)])).toEqual([])
    expect(buildDayChainConnections([])).toEqual([])
  })

  it('orders by sort_order regardless of input order', () => {
    const reqs = buildDayChainConnections([pt('c', 1, 3), pt('a', 1, 1), pt('b', 1, 2)])
    expect(reqs.map(r => [r.from_point_id, r.to_point_id])).toEqual([
      ['a', 'b'],
      ['b', 'c'],
    ])
  })

  it('handles gaps in sort_order (skipped duplicates) by chaining remaining points', () => {
    // day 1 kept sort_order 1 and 3 (2 was a skipped duplicate) -> still a valid chain
    const reqs = buildDayChainConnections([pt('a', 1, 1), pt('c', 1, 3)])
    expect(reqs).toEqual([{ from_point_id: 'a', to_point_id: 'c', mode: 'walking' }])
  })
})
