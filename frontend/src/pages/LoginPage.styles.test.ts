/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const styles = readFileSync(new URL('./LoginPage.css', import.meta.url), 'utf8')

describe('LoginPage Claude visual contract', () => {
  it('uses an open ivory canvas instead of the retired aurora glass card', () => {
    expect(styles).not.toContain('.login-blob')
    expect(styles).toMatch(/\.login-page\s*{[^}]*background:\s*var\(--bg\)/s)
    expect(styles).toMatch(/\.login-shell\s*{[^}]*max-width:/s)
  })

  it('keeps the second display line clay and the primary action slate', () => {
    expect(styles).toMatch(/\.login-title__accent\s*{[^}]*color:\s*var\(--primary\)/s)
    expect(styles).toMatch(/\.login-btn\s*{[^}]*background:\s*var\(--btn-solid\)/s)
    expect(styles).toMatch(/\.login-field__input:focus\s*{[^}]*var\(--primary\)[^}]*15%/s)
  })
})
