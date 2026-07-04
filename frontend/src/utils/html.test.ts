import { describe, expect, it } from 'vitest'
import { escapeHtml } from './html'

describe('escapeHtml', () => {
  it('escapes all HTML-significant characters', () => {
    expect(escapeHtml(`<a href="x" data-y='z'>&`)).toBe('&lt;a href=&quot;x&quot; data-y=&#39;z&#39;&gt;&amp;')
  })

  it('escapes & before entities so it is not double-escaped incorrectly', () => {
    expect(escapeHtml('Tom & Jerry <script>')).toBe('Tom &amp; Jerry &lt;script&gt;')
  })

  it('leaves plain text unchanged', () => {
    expect(escapeHtml('故宫博物院')).toBe('故宫博物院')
  })
})
