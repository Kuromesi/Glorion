// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('./PlansPage.css', import.meta.url), 'utf8')

describe('PlansPage AI entry visual contract', () => {
  it('anchors the dark spike mark to the coral AI callout', () => {
    const block = css.match(/\.plans-page__ai-orb\s*\{([\s\S]*?)\n\}/)?.[1] ?? ''

    expect(block).toContain('position: absolute')
    expect(block).toContain('background: var(--btn-solid)')
    expect(block).toContain('color: var(--on-dark)')
  })
})
