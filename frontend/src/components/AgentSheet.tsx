import { useState } from 'react'
import { AGENT_CREATE_SUGGESTIONS } from '../utils/agent-intent'

interface AgentSheetProps {
  onSubmit: (text: string) => void
  onClose: () => void
  submitting: boolean
  error: string | null
}

const SparkIcon = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M12 3v3m0 12v3m9-9h-3M6 12H3m13.5-6.5-2 2m-5 5-2 2m0-9 2 2m5 5 2 2" />
  </svg>
)

export default function AgentSheet({ onSubmit, onClose, submitting, error }: AgentSheetProps) {
  const [text, setText] = useState('')
  const canSubmit = !!text.trim() && !submitting

  const submit = (value: string) => {
    const v = value.trim()
    if (!v || submitting) return
    onSubmit(v)
  }

  return (
    <>
      {/* scrim */}
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 60,
          background: 'rgba(28,22,14,0.34)',
          animation: 'scrimIn 0.2s ease',
        }}
      />
      {/* sheet */}
      <div
        role="dialog"
        aria-label="Glorion 助手"
        style={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 61,
          background: 'var(--surface)',
          borderRadius: '24px 24px 0 0',
          padding: '8px 18px calc(20px + env(safe-area-inset-bottom))',
          boxShadow: '0 -12px 40px var(--shadow)',
          animation: 'sheetUp 0.32s var(--ease-out)',
          maxWidth: 600,
          margin: '0 auto',
        }}
      >
        <div
          style={{ width: 38, height: 4, borderRadius: 999, background: 'var(--border)', margin: '6px auto 16px' }}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: '50%',
              flexShrink: 0,
              background: 'var(--primary)',
              color: 'var(--surface)',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <SparkIcon />
          </div>
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>
              Glorion 助手
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 1 }}>
              想去哪、想找什么规划，都可以问我
            </div>
          </div>
        </div>

        {/* 帮我创建 */}
        <div style={{ marginTop: 16 }}>
          <div
            style={{
              fontSize: 10.5,
              letterSpacing: '0.06em',
              fontWeight: 700,
              color: 'var(--text-faint)',
              margin: '0 2px 8px',
            }}
          >
            帮我创建
          </div>
          <div style={{ display: 'grid', gap: 8 }}>
            {AGENT_CREATE_SUGGESTIONS.map(s => (
              <button
                key={s}
                type="button"
                onClick={() => submit(s)}
                disabled={submitting}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  width: '100%',
                  textAlign: 'left',
                  minHeight: 44,
                  padding: '11px 13px',
                  borderRadius: 14,
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)',
                  fontSize: 13,
                  cursor: submitting ? 'default' : 'pointer',
                }}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* 帮我发现 — disabled this phase
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 10.5, letterSpacing: '0.06em', fontWeight: 700, color: 'var(--text-faint)', margin: '0 2px 8px', display: 'flex', gap: 6, alignItems: 'center' }}>
            帮我发现
            <span style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--info)', background: 'var(--info-10)', padding: '2px 6px', borderRadius: 999 }}>即将上线</span>
          </div>
          <div style={{ display: 'grid', gap: 8 }}>
            {AGENT_DISCOVER_SUGGESTIONS.map(s => (
              <div
                key={s}
                aria-disabled="true"
                style={{
                  minHeight: 44, padding: '11px 13px', borderRadius: 14, display: 'flex', alignItems: 'center',
                  background: 'var(--bg)', border: '1px dashed var(--border)', color: 'var(--text-faint)', fontSize: 13,
                }}
              >
                {s}
              </div>
            ))}
          </div>
        </div>
        */}

        {/* composer */}
        <div
          style={{
            marginTop: 16,
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            background: 'var(--bg)',
            border: '1px solid var(--border)',
            borderRadius: 16,
            padding: '9px 9px 9px 14px',
          }}
        >
          <input
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit(text)
            }}
            placeholder="问我任何关于旅行的事"
            autoFocus
            disabled={submitting}
            style={{
              flex: 1,
              minWidth: 0,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              fontSize: 13,
              color: 'var(--text)',
              opacity: submitting ? 0.6 : 1,
            }}
          />
          <button
            type="button"
            aria-label="发送给 Glorion"
            onClick={() => submit(text)}
            disabled={!canSubmit}
            style={{
              width: 36,
              height: 36,
              flexShrink: 0,
              borderRadius: 12,
              border: 'none',
              background: canSubmit ? 'var(--primary)' : 'var(--border)',
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              cursor: canSubmit ? 'pointer' : 'default',
            }}
          >
            {submitting ? (
              <span
                aria-hidden
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  border: '2px solid rgba(255,255,255,0.4)',
                  borderTopColor: '#fff',
                  animation: 'spin 0.7s linear infinite',
                }}
              />
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12h14m-6-6 6 6-6 6" />
              </svg>
            )}
          </button>
        </div>
        {(submitting || error) && (
          <div
            role={error ? 'alert' : 'status'}
            style={{
              marginTop: 8,
              minHeight: 16,
              fontSize: 12,
              color: error ? 'var(--error)' : 'var(--text-muted)',
              textAlign: 'center',
            }}
          >
            {error ?? '正在创建规划…'}
          </div>
        )}
      </div>
    </>
  )
}
