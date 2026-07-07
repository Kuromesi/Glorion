import type { CSSProperties } from 'react'

export const bubblePanel: CSSProperties = {
  background: 'var(--glass-bg)',
  backdropFilter: 'blur(14px)',
  WebkitBackdropFilter: 'blur(14px)',
  borderRadius: 14,
  border: '1px solid var(--glass-border)',
  boxShadow: '0 8px 32px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.06)',
}

const CARET_SIZE = 13

/** Vertical gap between the pin and the bubble edge, per side. */
export const GAP_ABOVE = 18
export const GAP_BELOW = 14

export function bubbleCaret(above: boolean, left: number | 'center' = 'center'): CSSProperties {
  const base: CSSProperties = {
    position: 'absolute',
    left: left === 'center' ? '50%' : left,
    transform: `translateX(-50%) rotate(45deg)`,
    width: CARET_SIZE,
    height: CARET_SIZE,
    background: 'var(--surface)',
  }
  return above
    ? { ...base, bottom: -7, borderRight: '1px solid var(--glass-border)', borderBottom: '1px solid var(--glass-border)' }
    : { ...base, top: -7, borderLeft: '1px solid var(--glass-border)', borderTop: '1px solid var(--glass-border)' }
}

/**
 * Clamp a map bubble horizontally so it stays inside its container while the caret
 * still points at the pin. `x` is the pin's pixel x within the container; the bubble
 * is `bubbleWidth` wide. Returns the shell's absolute `left` and the caret's `left`
 * offset within the bubble. Falls back to a centered bubble when the container is
 * narrower than the bubble itself.
 */
export function clampBubbleX(
  x: number,
  containerWidth: number,
  bubbleWidth: number,
  margin = 8,
  caretInset = 14,
): { left: number; caret: number } {
  const half = bubbleWidth / 2
  const min = margin + half
  const max = containerWidth - margin - half
  const center = max >= min ? Math.min(Math.max(x, min), max) : containerWidth / 2
  const left = center - half
  const caret = Math.min(Math.max(x - left, caretInset), bubbleWidth - caretInset)
  return { left, caret }
}
