import type { CSSProperties } from 'react'

// A single shimmer bar. Compose these to mirror real content structure.
export function Skeleton({ width, height = 12, radius = 8, style }: {
  width?: number | string
  height?: number | string
  radius?: number
  style?: CSSProperties
}) {
  return (
    <div
      className="skeleton"
      style={{ width: width ?? '100%', height, borderRadius: radius, ...style }}
      aria-hidden="true"
    />
  )
}

// Placeholder that matches a plan/explore card (mini-map banner + title + meta).
export function PlanCardSkeleton() {
  return (
    <div
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 16,
        overflow: 'hidden',
        marginBottom: 14,
      }}
      aria-hidden="true"
    >
      <div className="skeleton" style={{ height: 88, borderRadius: 0 }} />
      <div style={{ padding: '14px 16px' }}>
        <Skeleton width="55%" height={14} />
        <Skeleton width="38%" height={11} style={{ marginTop: 8 }} />
        <div style={{ display: 'flex', gap: 12, marginTop: 12 }}>
          <Skeleton width={44} height={10} />
          <Skeleton width={44} height={10} />
        </div>
      </div>
    </div>
  )
}

// A list of card skeletons for the plans/explore loading state.
export function PlanListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div aria-busy="true" aria-label="加载中">
      {Array.from({ length: count }, (_, i) => (
        <PlanCardSkeleton key={i} />
      ))}
    </div>
  )
}
