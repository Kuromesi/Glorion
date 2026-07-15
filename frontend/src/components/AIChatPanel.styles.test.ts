/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const styles = readFileSync(new URL('./AIChatPanel.css', import.meta.url), 'utf8')

describe('AIChatPanel Claude visual contract', () => {
  it('uses coral for the assistant identity and a dark product surface for user messages', () => {
    expect(styles).toMatch(/\.ai-chat-header__mark\s*{[^}]*background:\s*var\(--primary\)/s)
    expect(styles).toMatch(/\.ai-chat-message--user\s*{[^}]*color:\s*var\(--on-dark\)/s)
    expect(styles).toMatch(/\.ai-chat-message--user\s*{[^}]*background:\s*var\(--surface-dark\)/s)
  })

  it('renders assistant prose as editorial serif with a coral streaming cursor', () => {
    expect(styles).toMatch(/\.ai-chat-message--assistant \.ai-markdown\s*{[^}]*font-family:\s*var\(--font-display\)/s)
    expect(styles).toMatch(
      /\.ai-chat-message--assistant\.is-streaming \.ai-markdown::after\s*{[^}]*background:\s*var\(--primary\)/s,
    )
  })

  it('keeps the composer send control on the slate workhorse button token', () => {
    expect(styles).toMatch(/\.ai-chat-composer__send\s*{[^}]*background:\s*var\(--btn-solid\)/s)
  })
})
