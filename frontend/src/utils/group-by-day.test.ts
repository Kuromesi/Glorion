import { describe, it, expect } from 'vitest'
import { groupByDay, flattenOrder } from './group-by-day'

const p = (id: string, day: number, sort: number) => ({ id, day_index: day, sort_order: sort } as any)

describe('groupByDay', () => {
  it('groups into dayCount buckets sorted by sort_order', () => {
    const pts = [p('a', 1, 1), p('c', 2, 0), p('b', 1, 0)]
    const g = groupByDay(pts, 3)
    expect(g.length).toBe(3)
    expect(g[0].map(x => x.id)).toEqual(['b', 'a'])
    expect(g[1].map(x => x.id)).toEqual(['c'])
    expect(g[2]).toEqual([])
  })
  it('clamps out-of-range day_index into valid buckets', () => {
    const pts = [p('a', 5, 0), p('b', 0, 0)]
    const g = groupByDay(pts, 2)
    expect(g.length).toBe(2)
    // day 5 clamps to last bucket (index 1), day 0 clamps to first (index 0)
    expect(g[1].map(x => x.id)).toContain('a')
    expect(g[0].map(x => x.id)).toContain('b')
  })
})

describe('flattenOrder', () => {
  it('flattens day-grouped points to id order', () => {
    expect(flattenOrder([[p('b', 1, 0)], [p('c', 2, 0)]])).toEqual(['b', 'c'])
  })
})
