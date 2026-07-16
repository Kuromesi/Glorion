// Parse AMap transit `steps` (a flat list of turn-level instructions) into the
// ride legs a traveler actually needs: which bus / metro line to board, in order.
// Walking sub-steps ("步行29米左转", "沿古文化街步行253米左转", …) are dropped —
// the connection popover shows only the transit to ride, not turn-by-turn walking.

export type TransitLineKind = 'bus' | 'subway'

export interface TransitRide {
  kind: TransitLineKind
  /** Full line name as returned, e.g. "863路" / "地铁1号线". */
  name: string
  /** Short token for the line bullet, e.g. "863" / "1". */
  badge: string
  /** Travel direction, e.g. "往东姜井公交站方向" (omitted when unknown). */
  direction?: string
  durationSeconds: number
}

// Rail-based modes AMap labels with these words; everything else is road bus.
const SUBWAY_RE = /地铁|轨道|号线|城际|轻轨|磁悬浮|快线|S\d/

/**
 * Turn AMap transit steps into ordered ride legs. A step is a ride when its
 * instruction starts with "乘坐" (e.g. "乘坐 863路(聚贤道公交站--东姜井公交站)");
 * all other steps are walking and are discarded.
 */
export function parseTransitRides(
  steps: { instruction: string; duration_seconds: number }[],
): TransitRide[] {
  const rides: TransitRide[] = []
  for (const step of steps) {
    const m = step.instruction.match(/^乘坐\s*(.+)$/)
    if (!m) continue // walking or other → not a ride the traveler boards

    const raw = m[1].trim()
    // Split "863路(聚贤道公交站--东姜井公交站)" into name + terminus pair.
    const paren = raw.match(/^(.*?)[（(](.+?)[)）]\s*$/)
    const name = (paren ? paren[1] : raw).trim()
    const kind: TransitLineKind = SUBWAY_RE.test(name) ? 'subway' : 'bus'

    let direction: string | undefined
    if (paren) {
      const terminus = paren[2]
        .split(/--|—+|->|→/)
        .map(s => s.trim())
        .filter(Boolean)
        .pop()
      if (terminus) direction = `往${terminus}方向`
    }

    const digits = name.match(/\d+/)
    const badge = digits ? digits[0] : name.replace(/^地铁/, '') || name

    rides.push({ kind, name, badge, direction, durationSeconds: step.duration_seconds })
  }
  return rides
}

/** Transfers = rides minus one (never negative). */
export function transferCount(rides: TransitRide[]): number {
  return Math.max(0, rides.length - 1)
}
