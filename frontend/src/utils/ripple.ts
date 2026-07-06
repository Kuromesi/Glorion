import type { MouseEvent } from 'react'

// Spawn a material-style ripple at the click point inside a positioned element.
// The element should have `position: relative; overflow: hidden`.
export function spawnRipple(e: MouseEvent<HTMLElement>): void {
  const host = e.currentTarget
  const rect = host.getBoundingClientRect()
  const size = Math.max(rect.width, rect.height)
  const ripple = document.createElement('span')
  ripple.className = 'ripple'
  ripple.style.width = ripple.style.height = `${size}px`
  ripple.style.left = `${e.clientX - rect.left}px`
  ripple.style.top = `${e.clientY - rect.top}px`
  host.appendChild(ripple)
  window.setTimeout(() => ripple.remove(), 600)
}
