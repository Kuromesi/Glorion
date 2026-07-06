// Convert empty strings / null / undefined to undefined. Useful when building
// API requests where the backend treats missing fields differently from empty
// strings (e.g., optional address, POI id, city).
export function optionalText(value: string | null | undefined): string | undefined {
  return value || undefined
}

// Convert null / undefined to undefined while preserving 0 and negative numbers.
// Useful for numeric API fields where the backend distinguishes missing from zero.
export function optionalNumber(value: number | null | undefined): number | undefined {
  return value ?? undefined
}
