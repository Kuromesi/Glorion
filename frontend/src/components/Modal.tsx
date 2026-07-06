import type { ReactNode } from 'react'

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
  return (
    <div
      role="presentation"
      onMouseDown={onCancel}
      className="scrim-in"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000,
        background: 'rgba(43,45,46,0.38)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        onMouseDown={e => e.stopPropagation()}
        className="modal-pop"
        style={{
          width: '100%',
          maxWidth: 380,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 16,
          boxShadow: '0 18px 48px rgba(43,45,46,0.18)',
          padding: 20,
        }}
      >
        <h2 id="modal-title" style={{ margin: '0 0 14px', fontSize: 18, color: 'var(--text)' }}>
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
                background: destructive ? 'var(--accent)' : 'var(--primary)',
                color: '#fff',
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
