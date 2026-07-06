import { haversineDistance } from './geo-utils'

export interface GlidePoint {
  lng: number
  lat: number
}

export interface GlideResult {
  lng: number
  lat: number
  /** Index of the segment (points[segIndex] -> points[segIndex + 1]) the glide is currently on. */
  segIndex: number
}

export interface ScreenPoint {
  x: number
  y: number
}

/**
 * Angle (degrees) of the `from -> to` vector in container/screen space, where x
 * grows right and y grows down. Used to rotate the comet tail so it trails along
 * the projected line direction. Returns 0 for a zero-length vector.
 */
export function screenAngleDeg(from: ScreenPoint, to: ScreenPoint): number {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (dx === 0 && dy === 0) return 0
  return (Math.atan2(dy, dx) * 180) / Math.PI
}

/**
 * Position a point at fraction `t` (0..1) along an ordered path, weighted by
 * geographic (great-circle) distance so travel speed is uniform across uneven
 * segments. Returns the interpolated coordinate plus the current segment index
 * (so callers can derive screen-space direction from the segment endpoints).
 */
export function pointAlongPath(points: GlidePoint[], t: number): GlideResult | null {
  if (points.length === 0) return null
  if (points.length === 1) {
    return { lng: points[0].lng, lat: points[0].lat, segIndex: 0 }
  }

  const clamped = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0

  // Cumulative segment distances.
  const segLengths: number[] = []
  let total = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const d = haversineDistance(a.lat, a.lng, b.lat, b.lng)
    segLengths.push(d)
    total += d
  }

  // Degenerate path (all points coincide): stay at the first point.
  if (total === 0) {
    return { lng: points[0].lng, lat: points[0].lat, segIndex: 0 }
  }

  const target = clamped * total
  let acc = 0
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i]
    if (len === 0) continue
    if (target <= acc + len || i === segLengths.length - 1) {
      const frac = Math.min(1, (target - acc) / len)
      const a = points[i]
      const b = points[i + 1]
      return {
        lng: a.lng + (b.lng - a.lng) * frac,
        lat: a.lat + (b.lat - a.lat) * frac,
        segIndex: i,
      }
    }
    acc += len
  }

  // Unreachable in practice (loop always returns), but keep types honest.
  const last = points.length - 1
  return { lng: points[last].lng, lat: points[last].lat, segIndex: last - 1 }
}
