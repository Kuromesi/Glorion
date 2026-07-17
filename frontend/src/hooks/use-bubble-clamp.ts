import { useLayoutEffect, useRef, useState } from 'react'
import { clampBubbleX, GAP_ABOVE, GAP_BELOW } from '../utils/bubble-styles'

/**
 * Positions a map bubble's shell so it stays fully inside the map container while its
 * caret still points at the pin. Attach the returned `ref` to the positioned shell
 * element. `x`/`y` are the pin's pixel coordinates within the container; `preferAbove`
 * is the desired vertical side, but the hook flips (and, if neither side fits, clamps)
 * based on the bubble's measured size so the top/bottom never gets cut off. Values are
 * null-safe until measured on the first layout pass.
 */
export function useBubbleClamp(x: number, y: number, preferAbove = true) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; caret: number; top: number; above: boolean } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return

    // Re-measure whenever the pin moves OR the bubble's own size changes (expanding the
    // ride list, async route/POI content arriving) — otherwise a bubble that grew after
    // the initial pass would overflow the bottom instead of flipping/pinning upward.
    const measure = () => {
      const container = el.offsetParent as HTMLElement | null
      const cw = container?.clientWidth ?? window.innerWidth
      const ch = container?.clientHeight ?? window.innerHeight
      const w = el.offsetWidth
      const h = el.offsetHeight
      const margin = 8

      const { left, caret } = clampBubbleX(x, cw, w)

      // Pick the side with room for the full bubble height; fall back to the preferred side.
      const fitsAbove = y - GAP_ABOVE - h >= margin
      const fitsBelow = y + GAP_BELOW + h <= ch - margin
      let above = preferAbove
      if (preferAbove && !fitsAbove && fitsBelow) above = false
      else if (!preferAbove && !fitsBelow && fitsAbove) above = true

      // Vertical clamp: even when the chosen side technically overflows (pin near an edge
      // with a tall bubble), keep the shell inside the container so nothing is cut off.
      const rawTop = above ? y - GAP_ABOVE - h : y + GAP_BELOW
      const top = Math.min(Math.max(rawTop, margin), Math.max(margin, ch - h - margin))

      setPos({ left, caret, top, above })
    }

    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [x, y, preferAbove])

  const shellLeft = pos ? pos.left : x
  const shellTop = pos ? pos.top : y
  const above = pos ? pos.above : preferAbove
  const shellTransform = pos
    ? undefined
    : ['translateX(-50%)', preferAbove ? 'translateY(-100%)' : null].filter(Boolean).join(' ') || undefined
  const caret: number | 'center' = pos ? pos.caret : 'center'

  return { ref, shellLeft, shellTop, shellTransform, above, caret }
}
