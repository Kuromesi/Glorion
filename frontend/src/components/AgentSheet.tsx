import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { AGENT_CREATE_SUGGESTIONS } from '../utils/agent-intent'
import './AgentSheet.css'

interface AgentSheetProps {
  onSubmit: (text: string) => void
  onClose: () => void
  submitting: boolean
  error: string | null
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'

const SparkIcon = ({ size = 18 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 3v3m0 12v3m9-9h-3M6 12H3m13.5-6.5-2 2m-5 5-2 2m0-9 2 2m5 5 2 2" />
  </svg>
)

export default function AgentSheet({ onSubmit, onClose, submitting, error }: AgentSheetProps) {
  const [text, setText] = useState('')
  const dialogRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const canSubmit = !!text.trim() && !submitting

  useEffect(() => {
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      cancelAnimationFrame(frame)
      document.body.style.overflow = previousOverflow
      restoreFocusRef.current?.focus()
    }
  }, [])

  const submit = (value: string) => {
    const v = value.trim()
    if (!v || submitting) return
    onSubmit(v)
  }

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key !== 'Tab') return

    const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? [])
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

  return createPortal(
    <div className="agent-dialog-layer" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-dialog-title"
        aria-describedby="agent-dialog-description"
        className="agent-dialog"
        onKeyDown={handleDialogKeyDown}
      >
        <div className="agent-dialog__grip" aria-hidden="true" />
        <header className="agent-dialog__header">
          <div className="agent-dialog__mark">
            <SparkIcon />
          </div>
          <div className="agent-dialog__identity">
            <h2 id="agent-dialog-title">Glorion 规划搭档</h2>
            <p id="agent-dialog-description">告诉我想去哪里，我会创建规划并在编辑器里继续完善。</p>
          </div>
          <button type="button" className="agent-dialog__close" aria-label="关闭 Glorion 规划搭档" onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        <div className="agent-dialog__body">
          <p className="agent-dialog__section-label">从一个想法开始</p>
          <div className="agent-dialog__suggestions">
            {AGENT_CREATE_SUGGESTIONS.map(suggestion => (
              <button
                key={suggestion}
                type="button"
                className="agent-dialog__suggestion"
                onClick={() => submit(suggestion)}
                disabled={submitting}
              >
                <SparkIcon size={14} />
                <span>{suggestion}</span>
                <span aria-hidden="true">→</span>
              </button>
            ))}
          </div>
        </div>

        <footer className="agent-dialog__footer">
          <label className="agent-dialog__composer">
            <span className="sr-only">告诉 Glorion 你的旅行想法</span>
            <input
              ref={inputRef}
              value={text}
              onChange={event => setText(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) submit(text)
              }}
              placeholder="例如：十月去京都看红叶，住四晚"
              disabled={submitting}
            />
            <button
              type="button"
              className="agent-dialog__send"
              aria-label="发送给 Glorion"
              onClick={() => submit(text)}
              disabled={!canSubmit}
            >
              {submitting ? (
                <span className="agent-dialog__spinner" aria-hidden="true" />
              ) : (
                <span aria-hidden="true">↑</span>
              )}
            </button>
          </label>
          <div className="agent-dialog__status" role={error ? 'alert' : 'status'}>
            {error ?? (submitting ? '正在创建规划…' : 'Enter 发送 · Esc 关闭')}
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
