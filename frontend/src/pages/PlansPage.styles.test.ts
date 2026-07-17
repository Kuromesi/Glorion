// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('./PlansPage.css', import.meta.url), 'utf8')

describe('PlansPage AI entry visual contract', () => {
  it('does not recreate a second floating AI affordance inside the page', () => {
    expect(css).not.toContain('.plans-page__ai-orb')
    expect(css).not.toContain('.plans-page__ai {')
  })
})
