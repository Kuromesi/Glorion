import type { PlanPoint } from '../api/points'
import type { PendingAiPoint } from '../api/ai'

// Normalize a point name for comparison: collapse whitespace and lowercase.
// Used by isDuplicateSavedPoint to detect name collisions that differ only in
// spacing or case (e.g., "西湖" vs "西 湖").
export function normalizePointName(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase()
}

// Detect whether a candidate AI point duplicates a saved point. Two points are
// considered duplicates if:
//   (a) both have non-empty AMap POI IDs and they match, OR
//   (b) their normalized names match.
// This guards against the agent suggesting a place the user already saved.
export function isDuplicateSavedPoint(candidate: PendingAiPoint, savedPoint: PlanPoint): boolean {
  const candidatePoiId = candidate.amap_poi_id?.trim()
  const savedPoiId = savedPoint.amap_poi_id?.trim()
  if (candidatePoiId && savedPoiId && candidatePoiId === savedPoiId) return true
  return normalizePointName(candidate.name) === normalizePointName(savedPoint.name)
}
