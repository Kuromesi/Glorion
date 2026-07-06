import { useRef, useEffect, useState } from 'react'

interface DropdownOption<T extends string> {
  readonly key: T
  readonly label: string
  readonly icon: string
  readonly color?: string
}

interface Props<T extends string> {
  value: T | null
  options: readonly DropdownOption<T>[]
  onChange: (key: T | null) => void
  width?: 'full' | 'auto'
}

export default function Dropdown<T extends string>({ value, options, onChange, width = 'auto' }: Props<T>) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [open])

  const current = options.find(o => o.key === value)
  const hasColorDot = options.some(o => o.color != null)

  return (
    <div ref={ref} style={{ position: 'relative', width: width === 'full' ? '100%' : 'auto' }} onMouseDown={e => e.stopPropagation()}>
      <button
        aria-label={current ? `当前选择：${current.label}` : '选择'}
        onClick={() => setOpen(!open)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          minHeight: 38,
          padding: '0 12px',
          width: width === 'full' ? '100%' : 'auto',
          borderRadius: 10,
          border: '1.5px solid var(--border)',
          cursor: 'pointer',
          fontSize: 12,
          fontWeight: current ? 500 : 500,
          background: 'var(--text-05)',
          color: 'var(--text)',
          justifyContent: 'space-between',
          fontFamily: 'var(--font-body)',
          transition: 'border-color 0.14s ease',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          {current?.color && (
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: current.color,
                flexShrink: 0,
                boxShadow: '0 0 0 1.5px rgba(255,255,255,0.6)',
              }}
            />
          )}
          {!hasColorDot && current?.icon && <span style={{ fontSize: 12 }}>{current.icon}</span>}
          <span>{current ? current.label : '选择'}</span>
        </span>
        <span style={{ fontSize: 9, color: 'var(--text-faint)', marginLeft: 4 }}>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: '100%',
            marginTop: 6,
            zIndex: 20,
            background: 'var(--glass-bg)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
            border: '1px solid var(--glass-border)',
            borderRadius: 10,
            padding: 4,
            minWidth: width === 'full' ? '100%' : 120,
            boxShadow: '0 4px 16px var(--shadow)',
          }}
        >
          {options.map(o => {
            const active = o.key === value
            return (
              <button
                type="button"
                key={o.key}
                onClick={() => {
                  onChange(o.key === value ? null : o.key)
                  setOpen(false)
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  height: 36,
                  padding: '0 8px',
                  borderRadius: 8,
                  cursor: 'pointer',
                  fontSize: 12,
                  background: active ? 'color-mix(in srgb, var(--primary) 8%, transparent)' : 'transparent',
                  color: active ? 'var(--primary)' : 'var(--text-muted)',
                  fontWeight: active ? 600 : 500,
                  border: 'none',
                  textAlign: 'left',
                  fontFamily: 'var(--font-body)',
                  transition: 'background 0.12s ease',
                }}
              >
                {o.color && (
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: o.color,
                      flexShrink: 0,
                      boxShadow: '0 0 0 1.5px rgba(255,255,255,0.6)',
                    }}
                  />
                )}
                {!hasColorDot && o.icon && <span style={{ fontSize: 12 }}>{o.icon}</span>}
                <span style={{ flex: 1 }}>{o.label}</span>
                {active && <span style={{ fontSize: 11, color: 'var(--primary)', fontWeight: 700 }}>✓</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
