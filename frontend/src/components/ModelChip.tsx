import { useState, useEffect, useRef } from 'react'
import type { AvailableModel } from '../types/settings'

interface Props {
  models: AvailableModel[]
  currentModel: string
  defaultModel: string
  onChange: (modelId: string) => void
}

export default function ModelChip({ models, currentModel, defaultModel, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleClick)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  const currentName = models.find(m => m.id === currentModel)?.name ?? currentModel
  const isOverridden = currentModel !== defaultModel

  const dotColor = (model: AvailableModel) => {
    if (model.is_custom) return 'var(--accent)'
    if (model.provider === 'Anthropic') return 'var(--primary)'
    if (model.provider === 'OpenAI') return 'var(--info)'
    return 'var(--text-faint)'
  }

  return (
    <div ref={ref} style={{ position: 'relative', marginLeft: 'auto' }}>
      <button
        type="button"
        aria-label="切换本次对话模型"
        onClick={() => setOpen(!open)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          minHeight: 44,
          padding: '0 10px',
          borderRadius: 8,
          background: 'color-mix(in srgb, var(--primary) 6%, transparent)',
          cursor: 'pointer',
          border: 'none',
        }}
      >
        <span style={{ fontSize: 10, fontWeight: 500, color: 'var(--primary)' }}>{currentName}</span>
        {isOverridden && (
          <span
            style={{
              fontSize: 8,
              fontWeight: 600,
              color: 'var(--info)',
              background: 'rgba(91,164,181,0.1)',
              padding: '2px 6px',
              borderRadius: 4,
            }}
          >
            已覆盖
          </span>
        )}
        <span style={{ fontSize: 7, color: 'var(--primary)' }}>▼</span>
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            width: 240,
            background: 'rgba(255,252,245,0.97)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
            borderRadius: 12,
            boxShadow: '0 8px 32px rgba(0,0,0,0.12)',
            border: '1px solid var(--border)',
            padding: 6,
            zIndex: 100,
          }}
        >
          <div
            style={{
              fontSize: 9,
              fontWeight: 600,
              color: 'var(--text-faint)',
              textTransform: 'uppercase' as const,
              letterSpacing: 0.5,
              padding: '6px 10px 4px',
            }}
          >
            本次对话使用
          </div>

          {models.map(model => {
            const isActive = model.id === currentModel
            const isDefault = model.id === defaultModel
            return (
              <button
                type="button"
                key={model.id}
                onClick={() => {
                  onChange(model.id)
                  setOpen(false)
                }}
                aria-pressed={isActive}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  minHeight: 44,
                  padding: '0 10px',
                  borderRadius: 8,
                  cursor: 'pointer',
                  background: isActive ? 'color-mix(in srgb, var(--primary) 8%, transparent)' : 'transparent',
                  transition: 'background 0.15s',
                  border: 'none',
                  textAlign: 'left',
                }}
              >
                <div
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: dotColor(model),
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: isActive ? 600 : 500,
                    color: isActive ? 'var(--primary)' : 'var(--text)',
                  }}
                >
                  {model.name}
                </span>
                {isDefault && !isActive && (
                  <span style={{ fontSize: 9, color: 'var(--text-faint)', marginLeft: 'auto' }}>默认</span>
                )}
                {isActive && (
                  <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--primary)', fontWeight: 700 }}>✓</span>
                )}
              </button>
            )
          })}

          <div style={{ height: 1, background: 'var(--border)', margin: '4px 10px' }} />
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '8px 10px 6px',
              fontSize: 9,
              color: 'var(--text-faint)',
            }}
          >
            <span>💡</span>
            <span>仅本次对话有效，新对话回到默认</span>
          </div>
        </div>
      )}
    </div>
  )
}
