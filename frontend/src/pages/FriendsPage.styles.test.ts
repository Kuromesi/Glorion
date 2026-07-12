/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const styles = readFileSync(new URL('./FriendsPage.css', import.meta.url), 'utf8')

describe('FriendsPage search field styles', () => {
  it('keeps the search field boundary and keyboard focus visible in dark mode', () => {
    expect(styles).toMatch(/\[data-theme='dark'\] \.friends-page \.friends-search-field\s*{[^}]*background:/s)
    expect(styles).toMatch(/\[data-theme='dark'\] \.friends-page \.friends-search-field\s*{[^}]*border-color:/s)
    expect(styles).toMatch(
      /\[data-theme='dark'\] \.friends-page \.friends-search-field:focus-within\s*{[^}]*border-color:/s,
    )
    expect(styles).toMatch(
      /\[data-theme='dark'\] \.friends-page \.friends-search-field:focus-within\s*{[^}]*box-shadow:[^}]*var\(--primary\)/s,
    )
  })
})
