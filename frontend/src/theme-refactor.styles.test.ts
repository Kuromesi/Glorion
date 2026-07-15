/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('Claude semantic color migration', () => {
  it('keeps validation and destructive states on the error token rather than teal accent', () => {
    const profile = read('./pages/ProfileEditPage.css')
    const admin = read('./pages/AdminPage.css')
    const invite = read('./pages/InvitePage.tsx')
    const agentSheet = read('./components/AgentSheet.css')
    const pointEditor = read('./components/drawer/PointEditor.tsx')
    const mapPopover = read('./components/MapPopover.tsx')
    const sharePanel = read('./components/SharePanel.tsx')

    expect(profile).toMatch(/\.profile-edit-page__avatar-error\s*{[^}]*var\(--error\)/s)
    expect(profile).toMatch(/\.profile-edit-field__error\s*{[^}]*var\(--error\)/s)
    expect(admin).toMatch(/\.btn-ghost\.danger:hover\s*{[^}]*var\(--error\)/s)
    expect(admin).toMatch(/\.level-pill\.active\.level-error\s*{[^}]*var\(--error\)/s)
    expect(invite).toContain("status === 'error' ? 'var(--error)'")
    expect(agentSheet).toMatch(/\.agent-dialog__status\[role='alert'\]\s*{[^}]*var\(--error\)/s)
    expect(pointEditor).toContain("color: 'var(--error)'")
    expect(mapPopover).toContain("background: 'color-mix(in srgb, var(--error) 10%, transparent)'")
    expect(sharePanel).toContain("color: 'var(--error)'")
  })
})
