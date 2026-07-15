import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { ToastContext, type ToastKind } from './toast-context'

interface ToastItem {
  id: number
  message: string
  kind: ToastKind
  leaving: boolean
}

const VISIBLE_MS = 3200
const LEAVE_MS = 300

const KIND_STYLE: Record<ToastKind, { bg: string; icon: string }> = {
  success: { bg: 'var(--success)', icon: '✓' },
  error: { bg: 'var(--error)', icon: '✕' },
  info: { bg: 'var(--surface-dark)', icon: 'ℹ' },
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  const showToast = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.random()
    setToasts(prev => [...prev, { id, message, kind, leaving: false }])
    // Start the exit animation, then remove after it finishes.
    window.setTimeout(() => {
      setToasts(prev => prev.map(t => (t.id === id ? { ...t, leaving: true } : t)))
      window.setTimeout(() => {
        setToasts(prev => prev.filter(t => t.id !== id))
      }, LEAVE_MS)
    }, VISIBLE_MS)
  }, [])

  const value = useMemo(() => ({ showToast }), [showToast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        style={{
          position: 'fixed',
          top: 18,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 3000,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          width: 'min(360px, calc(100vw - 32px))',
          pointerEvents: 'none',
        }}
      >
        {toasts.map(toast => {
          const k = KIND_STYLE[toast.kind] ?? KIND_STYLE.info
          return (
            <div
              key={toast.id}
              className={toast.leaving ? 'toast-leave' : 'toast-enter'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 14px',
                borderRadius: 12,
                background: k.bg,
                color: '#fff',
                fontSize: 13,
                fontWeight: 600,
                boxShadow: '0 8px 24px color-mix(in srgb, var(--text) 18%, transparent)',
              }}
            >
              <span style={{ fontWeight: 800, flexShrink: 0 }} aria-hidden="true">
                {k.icon}
              </span>
              {toast.message}
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}
