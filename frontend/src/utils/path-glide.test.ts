import { describe, expect, it } from 'vitest'
import { pointAlongPath, screenAngleDeg } from './path-glide'

// Points laid along the equator (lat 0) so great-circle distance is exactly
// proportional to the longitude delta — lets us assert interpolated positions.
function p(lng: number): { lng: number; lat: number } {
  return { lng, lat: 0 }
}

describe('pointAlongPath', () => {
  it('returns null for an empty path', () => {
    expect(pointAlongPath([], 0.5)).toBeNull()
  })

  it('returns the sole point for a single-point path', () => {
    expect(pointAlongPath([p(3)], 0.5)).toEqual({ lng: 3, lat: 0, segIndex: 0 })
  })

  it('returns the start at t=0 and the end at t=1', () => {
    const path = [p(0), p(10)]
    expect(pointAlongPath(path, 0)).toMatchObject({ lng: 0, segIndex: 0 })
    expect(pointAlongPath(path, 1)).toMatchObject({ lng: 10, segIndex: 0 })
  })

  it('interpolates the midpoint of a single segment', () => {
    const r = pointAlongPath([p(0), p(10)], 0.5)!
    expect(r.lng).toBeCloseTo(5, 6)
    expect(r.segIndex).toBe(0)
  })

  it('weights t by geographic distance across uneven segments', () => {
    // AB length 3, BC length 1, total 4. t=0.5 -> target distance 2, which
    // falls inside AB (the longer segment) at 2/3 of its length -> lng 2.
    const path = [p(0), p(3), p(4)]
    const r = pointAlongPath(path, 0.5)!
    expect(r.lng).toBeCloseTo(2, 6)
    expect(r.segIndex).toBe(0)
  })

  it('reports the later segment index once t crosses into it', () => {
    // total 4, t=0.875 -> target 3.5 -> inside BC (3..4) at its midpoint.
    const r = pointAlongPath([p(0), p(3), p(4)], 0.875)!
    expect(r.lng).toBeCloseTo(3.5, 6)
    expect(r.segIndex).toBe(1)
  })

  it('clamps t outside [0,1]', () => {
    const path = [p(0), p(10)]
    expect(pointAlongPath(path, -1)).toMatchObject({ lng: 0 })
    expect(pointAlongPath(path, 2)).toMatchObject({ lng: 10 })
  })

  it('returns the first point without NaN when all points coincide', () => {
    const r = pointAlongPath([p(5), p(5), p(5)], 0.5)!
    expect(r.lng).toBe(5)
    expect(r.lat).toBe(0)
    expect(r.segIndex).toBe(0)
  })
})

describe('screenAngleDeg', () => {
  // Screen space: x grows right, y grows down (container pixels).
  it('is 0 pointing right', () => {
    expect(screenAngleDeg({ x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(0, 6)
  })

  it('is 90 pointing down', () => {
    expect(screenAngleDeg({ x: 0, y: 0 }, { x: 0, y: 10 })).toBeCloseTo(90, 6)
  })

  it('is -90 pointing up', () => {
    expect(screenAngleDeg({ x: 0, y: 0 }, { x: 0, y: -10 })).toBeCloseTo(-90, 6)
  })

  it('is 45 pointing down-right', () => {
    expect(screenAngleDeg({ x: 0, y: 0 }, { x: 5, y: 5 })).toBeCloseTo(45, 6)
  })

  it('falls back to 0 for a zero-length vector', () => {
    expect(screenAngleDeg({ x: 3, y: 3 }, { x: 3, y: 3 })).toBe(0)
  })
})
