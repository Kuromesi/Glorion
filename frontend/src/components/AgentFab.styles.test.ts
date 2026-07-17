// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')

describe('AgentFab visual contract', () => {
  it('uses fixed dark background and white icon for consistent visibility across themes', () => {
    const block = css.match(/\.agent-fab\s*\{([\s\S]*?)\n\}/)?.[1] ?? ''

    expect(block).toContain('background: #141413')
    expect(block).toContain('color: #fff')
    expect(block).not.toContain('var(--primary)')
    expect(block).not.toContain('animation:')
  })
})
