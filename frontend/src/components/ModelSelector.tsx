import { useState } from 'react'
import type { AvailableModel } from '../types/settings'

interface Props {
  models: AvailableModel[]
  selected: string
  onSelect: (modelId: string) => void
  loading?: boolean
}

export default function ModelSelector({ models, selected, onSelect, loading }: Props) {
  const [open, setOpen] = useState(false)
  const current = models.find(m => m.id === selected)

  const handlePick = (modelId: string) => {
    onSelect(modelId)
    setOpen(false)
  }

  return (
    <>
      {/* Compact entry row */}
      <button
        type="button"
        aria-label="选择默认 AI 模型"
        onClick={() => setOpen(true)}
        className="card"
        style={{
          width: '100%',
          padding: '14px 16px',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          textAlign: 'left',
        }}
      >
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            background: 'rgba(26,92,76,0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 14,
            flexShrink: 0,
            color: 'var(--forest)',
            fontWeight: 600,
          }}
        >
          ✦
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11, color: 'var(--pencil)', fontWeight: 500 }}>AI 规划搭档</div>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink)', marginTop: 1 }}>
            {current?.name ?? '选择模型'}
          </div>
        </div>
        <span style={{ fontSize: 16, color: 'var(--smoke)' }}>›</span>
      </button>

      {/* Full-screen selection panel */}
      {open && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'var(--paper)',
            zIndex: 1000,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Header */}
          <div style={{ padding: '48px 16px 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              aria-label="关闭模型选择"
              onClick={() => setOpen(false)}
              style={{
                minWidth: 44,
                minHeight: 44,
                background: 'none',
                border: 'none',
                fontSize: 20,
                cursor: 'pointer',
                color: 'var(--ink)',
              }}
            >
              ←
            </button>
            <h2
              style={{
                fontSize: 18,
                fontWeight: 700,
                color: 'var(--ink)',
                fontFamily: 'var(--font-display)',
                margin: 0,
              }}
            >
              AI 规划搭档
            </h2>
          </div>

          {/* Model list */}
          <div style={{ flex: 1, overflow: 'auto', padding: '8px 16px 32px' }}>
            <div style={{ fontSize: 11, color: 'var(--pencil)', marginBottom: 14, lineHeight: 1.5 }}>
              选择一个默认模型，新对话都会使用它。你也可以在聊天中临时切换。
            </div>

            {models.map(model => {
              const isActive = model.id === selected
              return (
                <button
                  type="button"
                  key={model.id}
                  onClick={() => !loading && handlePick(model.id)}
                  aria-pressed={isActive}
                  style={{
                    width: '100%',
                    padding: 14,
                    borderRadius: 12,
                    border: `1.5px solid ${isActive ? 'var(--forest)' : 'var(--border)'}`,
                    background: isActive ? 'rgba(26,92,76,0.04)' : 'var(--cream)',
                    marginBottom: 10,
                    cursor: loading ? 'default' : 'pointer',
                    transition: 'all 0.2s',
                    opacity: loading ? 0.6 : 1,
                    textAlign: 'left',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 10,
                        background: isActive ? 'rgba(26,92,76,0.1)' : 'var(--paper)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 12,
                        fontWeight: 700,
                        flexShrink: 0,
                        color: isActive ? 'var(--forest)' : 'var(--pencil)',
                      }}
                    >
                      {model.provider[0]}
                    </div>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>{model.name}</div>
                      <div style={{ fontSize: 10, color: 'var(--smoke)', marginTop: 1 }}>{model.provider}</div>
                    </div>
                    <div
                      style={{
                        marginLeft: 'auto',
                        width: 20,
                        height: 20,
                        borderRadius: '50%',
                        border: `1.5px solid ${isActive ? 'var(--forest)' : 'var(--border)'}`,
                        background: isActive ? 'var(--forest)' : 'transparent',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        transition: 'all 0.15s',
                      }}
                    >
                      {isActive && <span style={{ color: '#fff', fontSize: 11, fontWeight: 700 }}>✓</span>}
                    </div>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--pencil)', lineHeight: 1.5, paddingLeft: 42 }}>
                    {model.description}
                  </div>
                  <div style={{ display: 'flex', gap: 4, paddingLeft: 42, marginTop: 6, flexWrap: 'wrap' as const }}>
                    {model.tags.map(tag => (
                      <span
                        key={tag}
                        style={{
                          fontSize: 9,
                          padding: '2px 7px',
                          borderRadius: 5,
                          background:
                            tag === '推荐' ? 'rgba(232,111,90,0.1)' : isActive ? 'rgba(26,92,76,0.08)' : 'var(--paper)',
                          color: tag === '推荐' ? 'var(--coral)' : isActive ? 'var(--forest)' : 'var(--pencil)',
                          fontWeight: tag === '推荐' ? 600 : 500,
                        }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}
