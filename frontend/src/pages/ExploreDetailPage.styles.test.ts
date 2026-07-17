/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const styles = readFileSync(new URL('./ExploreDetailPage.css', import.meta.url), 'utf8')

describe('ExploreDetailPage Claude visual contract', () => {
  it('uses the dark product surface for the itinerary hero', () => {
    expect(styles).toMatch(/\.ed-hero\s*{[^}]*background:\s*var\(--surface-dark\)/s)
    expect(styles).not.toMatch(/\.ed-hero\s*{[^}]*linear-gradient/s)
  })

  it('keeps the selected day restrained rather than filling it coral', () => {
    expect(styles).toMatch(/\.ed-day-tab\.active\s*{[^}]*background:\s*var\(--surface-dark\)/s)
    expect(styles).toMatch(/\.ed-day-tab\.active\s*{[^}]*color:\s*var\(--on-dark\)/s)
  })
})
