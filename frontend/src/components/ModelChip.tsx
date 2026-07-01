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
    if (model.provider === 'Anthropic') return 'var(--forest)'
    if (model.provider === 'OpenAI') return 'var(--sky)'
    return 'var(--coral)'
  }

  return (
    <div ref={ref} style={{ position: 'relative', marginLeft: 'auto' }}>
      <div
        onClick={() => setOpen(!open)}
        style={{
          display: 'flex', alignItems: 'center', gap: 5,
          padding: '5px 10px', borderRadius: 8,
          background: 'rgba(26,92,76,0.06)', cursor: 'pointer',
        }}
      >
        <span style={{ fontSize: 10, fontWeight: 500, color: 'var(--forest)' }}>{currentName}</span>
        {isOverridden && (
          <span style={{
            fontSize: 8, fontWeight: 600, color: 'var(--sky)',
            background: 'rgba(91,164,181,0.1)',
            padding: '2px 6px', borderRadius: 4,
          }}>已覆盖</span>
        )}
        <span style={{ fontSize: 7, color: 'var(--forest)' }}>▼</span>
      </div>

      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 6px)', right: 0,
          width: 240, background: 'rgba(255,252,245,0.97)',
          backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
          borderRadius: 12, boxShadow: '0 8px 32px rgba(0,0,0,0.12)',
          border: '1px solid var(--border)', padding: 6, zIndex: 100,
        }}>
          <div style={{
            fontSize: 9, fontWeight: 600, color: 'var(--smoke)',
            textTransform: 'uppercase' as const, letterSpacing: 0.5,
            padding: '6px 10px 4px',
          }}>
            本次对话使用
          </div>

          {models.map((model) => {
            const isActive = model.id === currentModel
            const isDefault = model.id === defaultModel
            return (
              <div
                key={model.id}
                onClick={() => { onChange(model.id); setOpen(false) }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  padding: '9px 10px', borderRadius: 8, cursor: 'pointer',
                  background: isActive ? 'rgba(26,92,76,0.08)' : 'transparent',
                  transition: 'background 0.15s',
                }}
              >
                <div style={{
                  width: 7, height: 7, borderRadius: '50%',
                  background: dotColor(model), flexShrink: 0,
                }} />
                <span style={{
                  fontSize: 11, fontWeight: isActive ? 600 : 500,
                  color: isActive ? 'var(--forest)' : 'var(--ink)',
                }}>
                  {model.name}
                </span>
                {isDefault && !isActive && (
                  <span style={{ fontSize: 9, color: 'var(--smoke)', marginLeft: 'auto' }}>默认</span>
                )}
                {isActive && (
                  <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--forest)', fontWeight: 700 }}>✓</span>
                )}
              </div>
            )
          })}

          <div style={{ height: 1, background: 'var(--border)', margin: '4px 10px' }} />
          <div style={{
            display: 'flex', alignItems: 'center', gap: 5,
            padding: '8px 10px 6px', fontSize: 9, color: 'var(--smoke)',
          }}>
            <span>💡</span>
            <span>仅本次对话有效，新对话回到默认</span>
          </div>
        </div>
      )}
    </div>
  )
}
