// @vitest-environment jsdom
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AppSheet from './AppSheet'

afterEach(cleanup)

describe('AppSheet', () => {
  it('modal mode renders a scrim dialog, closes on Escape and click-outside', () => {
    const onClose = vi.fn()
    render(
      <AppSheet open modal onClose={onClose} ariaLabel="测试面板">
        <button type="button">动作</button>
      </AppSheet>,
    )
    const dialog = document.querySelector('.app-sheet--modal') as HTMLElement
    const scrim = document.querySelector('.app-sheet__scrim') as HTMLElement
    expect(dialog).toBeTruthy()
    expect(scrim).toBeTruthy()
    expect(dialog.getAttribute('role')).toBe('dialog')
    expect(dialog.getAttribute('aria-modal')).toBe('true')

    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    // Click on the scrim itself (outside the dialog) closes; click inside does not.
    fireEvent.mouseDown(within(dialog).getByRole('button', { name: '动作' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.mouseDown(scrim)
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('modal mode traps focus when tabbing past the last control', () => {
    render(
      <AppSheet open modal onClose={vi.fn()} ariaLabel="测试面板" footer={<button type="button">末尾</button>}>
        <button type="button">首个</button>
      </AppSheet>,
    )
    const dialog = document.querySelector('.app-sheet--modal') as HTMLElement
    const first = within(dialog).getByRole('button', { name: '首个' })
    const last = within(dialog).getByRole('button', { name: '末尾' })

    last.focus()
    fireEvent.keyDown(dialog, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
  })

  it('non-modal mode renders no scrim and is not a dialog', () => {
    render(
      <AppSheet open onClose={vi.fn()}>
        <p>内容</p>
      </AppSheet>,
    )
    expect(document.querySelector('.app-sheet__scrim')).toBeNull()
    const sheet = document.querySelector('.app-sheet') as HTMLElement
    expect(sheet.getAttribute('role')).toBeNull()
    expect(sheet.getAttribute('aria-modal')).toBeNull()
  })

  it('draggable mode exposes a grip handle that toggles half/full on tap', () => {
    render(
      <AppSheet open draggable onClose={vi.fn()}>
        <p>聊天</p>
      </AppSheet>,
    )
    const sheet = document.querySelector('.app-sheet--draggable') as HTMLElement
    expect(sheet.classList.contains('app-sheet--half')).toBe(true)

    const grip = within(sheet).getByRole('button', { name: '展开助手至全屏' })
    // A pointer down/up with no travel is a tap → toggles to full.
    grip.setPointerCapture = vi.fn()
    fireEvent.pointerDown(grip, { clientY: 400 })
    fireEvent.pointerUp(grip, { clientY: 400 })
    expect(sheet.classList.contains('app-sheet--full')).toBe(true)
  })

  it('renders nothing when closed', () => {
    render(
      <AppSheet open={false} onClose={vi.fn()}>
        <p>隐藏</p>
      </AppSheet>,
    )
    expect(document.querySelector('.app-sheet')).toBeNull()
  })
})
