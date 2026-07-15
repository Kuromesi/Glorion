// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')

describe('AgentFab visual contract', () => {
  it('uses the dark product surface instead of consuming the coral accent', () => {
    const block = css.match(/\.agent-fab\s*\{([\s\S]*?)\n\}/)?.[1] ?? ''

    expect(block).toContain('background: var(--btn-solid)')
    expect(block).toContain('color: var(--on-dark)')
    expect(block).not.toContain('var(--primary)')
    expect(block).not.toContain('animation:')
  })
})
