import { useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'

const FOCUSABLE_SELECTOR = 'button, input, textarea, select, [tabindex]'

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    element => !element.hasAttribute('disabled') && element.tabIndex >= 0,
  )
}

interface ModalProps {
  title: string
  children: ReactNode
  confirmText?: string
  cancelText?: string
  destructive?: boolean
  confirmDisabled?: boolean
  onConfirm?: () => void
  onCancel: () => void
}

export default function Modal({
  title,
  children,
  confirmText = '确认',
  cancelText = '取消',
  destructive = false,
  confirmDisabled = false,
  onConfirm,
  onCancel,
}: ModalProps) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialog = dialogRef.current
    const preferredFocus = dialog?.querySelector<HTMLElement>('[autofocus]')
    const firstFocus = preferredFocus ?? (dialog ? getFocusableElements(dialog)[0] : null)
    firstFocus?.focus()
    return () => {
      previouslyFocused?.focus()
    }
  }, [])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
      return
    }
    if (event.key !== 'Tab' || !dialogRef.current) return

    const focusable = getFocusableElements(dialogRef.current)
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <div
      role="presentation"
      onMouseDown={onCancel}
      className="scrim-in"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000,
        background: 'color-mix(in srgb, var(--text) 42%, transparent)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={e => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="modal-pop"
        style={{
          width: '100%',
          maxWidth: 380,
          background: 'var(--surface-bright)',
          border: '1px solid var(--border)',
          borderRadius: 16,
          boxShadow: '0 18px 48px color-mix(in srgb, var(--text) 18%, transparent)',
          padding: 20,
        }}
      >
        <h2 id={titleId} style={{ margin: '0 0 14px', fontSize: 18, color: 'var(--text)' }}>
          {title}
        </h2>
        <div>{children}</div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
          <button
            type="button"
            onClick={onCancel}
            style={{
              minWidth: 72,
              minHeight: 44,
              padding: '0 16px',
              borderRadius: 12,
              border: '1px solid var(--border)',
              background: 'var(--bg)',
              color: 'var(--text-muted)',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {cancelText}
          </button>
          {onConfirm && (
            <button
              type="button"
              onClick={onConfirm}
              disabled={confirmDisabled}
              style={{
                minWidth: 72,
                minHeight: 44,
                padding: '0 16px',
                borderRadius: 12,
                border: 'none',
                background: destructive ? 'var(--error)' : 'var(--btn-solid)',
                color: destructive ? '#fff' : 'var(--btn-solid-fg)',
                fontWeight: 700,
                cursor: confirmDisabled ? 'not-allowed' : 'pointer',
                opacity: confirmDisabled ? 0.5 : 1,
              }}
            >
              {confirmText}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
