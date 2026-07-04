import { useRef, useEffect, useState } from 'react'

interface DropdownOption<T extends string> {
  readonly key: T
  readonly label: string
  readonly icon: string
}

interface Props<T extends string> {
  value: T | null
  options: readonly DropdownOption<T>[]
  onChange: (key: T | null) => void
}

export default function Dropdown<T extends string>({ value, options, onChange }: Props<T>) {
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

  return (
    <div ref={ref} style={{ position: 'relative' }} onMouseDown={e => e.stopPropagation()}>
      <button
        aria-label={current ? `当前类型：${current.label}` : '选择类型'}
        onClick={() => setOpen(!open)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          minHeight: 44,
          padding: '0 10px',
          borderRadius: 10,
          border: 'none',
          cursor: 'pointer',
          fontSize: 11,
          fontWeight: current ? 600 : 500,
          background: current ? 'rgba(26,92,76,0.1)' : 'rgba(26,92,76,0.06)',
          color: current ? '#1A5C4C' : '#6b6860',
        }}
      >
        {current ? `${current.icon} ${current.label}` : '选择类型'}
        <span style={{ fontSize: 8, color: '#c4bfb4', marginLeft: 2 }}>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: '100%',
            marginTop: 4,
            zIndex: 20,
            background: 'rgba(255,255,255,0.97)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            borderRadius: 10,
            padding: 4,
            minWidth: 120,
            boxShadow: '0 4px 16px rgba(0,0,0,0.1)',
          }}
        >
          {options.map(o => (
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
                gap: 6,
                minHeight: 44,
                padding: '0 8px',
                borderRadius: 8,
                cursor: 'pointer',
                fontSize: 11,
                background: o.key === value ? 'rgba(26,92,76,0.08)' : 'transparent',
                color: o.key === value ? '#1A5C4C' : '#6b6860',
                fontWeight: o.key === value ? 600 : 400,
                border: 'none',
                textAlign: 'left',
              }}
            >
              <span>{o.icon}</span>
              <span>{o.label}</span>
              {o.key === value && <span style={{ fontSize: 10, color: '#1A5C4C', marginLeft: 'auto' }}>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
