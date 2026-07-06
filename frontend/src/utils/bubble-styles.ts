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

export function bubbleCaret(above: boolean, left: number | 'center' = 'center'): CSSProperties {
  const base: CSSProperties = {
    position: 'absolute',
    left: left === 'center' ? '50%' : left,
    transform: `translateX(-50%) rotate(45deg)`,
    width: CARET_SIZE,
    height: CARET_SIZE,
    background: 'var(--cream)',
  }
  return above
    ? { ...base, bottom: -7, borderRight: '1px solid var(--glass-border)', borderBottom: '1px solid var(--glass-border)' }
    : { ...base, top: -7, borderLeft: '1px solid var(--glass-border)', borderTop: '1px solid var(--glass-border)' }
}

export function bubbleShellY(y: number, above: boolean): number {
  return above ? y - 18 : y + 14
}
