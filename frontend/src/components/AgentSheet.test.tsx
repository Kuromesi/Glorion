// @vitest-environment jsdom
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AgentSheet from './AgentSheet'

afterEach(cleanup)

describe('AgentSheet', () => {
  it('renders in a modal portal and closes on Escape', () => {
    const onClose = vi.fn()
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()

    const view = render(<AgentSheet onSubmit={vi.fn()} onClose={onClose} submitting={false} error={null} />)
    const dialog = view.getByRole('dialog', { name: 'Glorion 规划搭档' })

    expect(dialog.getAttribute('aria-modal')).toBe('true')
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('offers a visible close control and submits a suggestion', () => {
    const onClose = vi.fn()
    const onSubmit = vi.fn()
    const view = render(<AgentSheet onSubmit={onSubmit} onClose={onClose} submitting={false} error={null} />)
    const dialog = view.getByRole('dialog', { name: 'Glorion 规划搭档' })

    fireEvent.click(within(dialog).getByRole('button', { name: '关闭 Glorion 规划搭档' }))
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.click(within(dialog).getByRole('button', { name: /京都赏枫/ }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('keeps focus inside the dialog when tabbing past its last control', () => {
    const view = render(<AgentSheet onSubmit={vi.fn()} onClose={vi.fn()} submitting={false} error={null} />)
    const dialog = view.getByRole('dialog', { name: 'Glorion 规划搭档' })
    const close = within(dialog).getByRole('button', { name: '关闭 Glorion 规划搭档' })
    const send = within(dialog).getByRole('button', { name: '发送给 Glorion' })

    send.removeAttribute('disabled')
    send.focus()
    fireEvent.keyDown(dialog, { key: 'Tab' })
    expect(document.activeElement).toBe(close)
  })
})
