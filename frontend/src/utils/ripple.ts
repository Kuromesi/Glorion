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

// Spawn a soft, centered glow pulse — the agent FAB's click feedback. Unlike the
// white material ripple, this is a same-hue aura that spreads out from the button
// centre and fades, matching the button's glow language. The host must NOT clip
// overflow (so the glow can spread beyond it); styling lives in `.agent-glow-pulse`.
export function spawnGlowPulse(e: MouseEvent<HTMLElement>): void {
  const host = e.currentTarget
  const pulse = document.createElement('span')
  pulse.className = 'agent-glow-pulse'
  host.appendChild(pulse)
  window.setTimeout(() => pulse.remove(), 720)
}
