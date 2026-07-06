import { useLayoutEffect, useRef, useState } from 'react'
import { clampBubbleX } from '../utils/bubble-styles'

/**
 * Positions a map bubble's shell so it stays inside the map container while its caret
 * still points at the pin. Attach the returned `ref` to the positioned shell element.
 * `x`/`y` are the pin's pixel coordinates within the container; `above` controls the
 * vertical flip. Values are null-safe until measured on the first layout pass.
 */
export function useBubbleClamp(x: number, y: number, above: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [hpos, setHpos] = useState<{ left: number; caret: number } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const container = el.offsetParent as HTMLElement | null
    const cw = container?.clientWidth ?? window.innerWidth
    setHpos(clampBubbleX(x, cw, el.offsetWidth))
  }, [x, y])

  const shellLeft = hpos ? hpos.left : x
  const shellTransform =
    [hpos ? null : 'translateX(-50%)', above ? 'translateY(-100%)' : null].filter(Boolean).join(' ') || undefined
  const caret: number | 'center' = hpos ? hpos.caret : 'center'

  return { ref, shellLeft, shellTransform, caret }
}
