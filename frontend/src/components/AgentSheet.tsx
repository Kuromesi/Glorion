import { useState } from 'react'
import AppSheet from './AppSheet'
import { AGENT_CREATE_SUGGESTIONS } from '../utils/agent-intent'
import './AgentSheet.css'

interface AgentSheetProps {
  onSubmit: (text: string) => void
  onClose: () => void
  submitting: boolean
  error: string | null
}

const SparkIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="#fff" aria-hidden="true">
    <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z" />
  </svg>
)

// The home AI launcher: "start a new plan from a prompt". It supplies only its content
// (header / suggestions / composer); the dialog chrome, scrim, focus-trap and open
// animation come from the shared <AppSheet modal> shell so it stays in lockstep with the
// plan-editor sheet.
export default function AgentSheet({ onSubmit, onClose, submitting, error }: AgentSheetProps) {
  const [text, setText] = useState('')
  const canSubmit = !!text.trim() && !submitting

  const submit = (value: string) => {
    const v = value.trim()
    if (!v || submitting) return
    onSubmit(v)
  }

  return (
    <AppSheet
      open
      modal
      onClose={onClose}
      ariaLabelledBy="agent-dialog-title"
      ariaDescribedBy="agent-dialog-description"
      header={
        <>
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
        </>
      }
      footer={
        <>
          <label className="agent-dialog__composer">
            <span className="sr-only">告诉 Glorion 你的旅行想法</span>
            <input
              data-autofocus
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
        </>
      }
    >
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
    </AppSheet>
  )
}
