import type { CSSProperties } from 'react'

interface Option<T extends string> {
  readonly key: T
  readonly icon: string
  readonly color: string
}

interface Props<T extends string> {
  value: T | null
  options: readonly Option<T>[]
  onChange: (key: T | null) => void
}

export default function Segmented<T extends string>({ value, options, onChange }: Props<T>) {
  const track: CSSProperties = {
    display: 'flex',
    background: 'var(--text-05)',
    borderRadius: 10,
    padding: 3,
    gap: 2,
  }

  return (
    <div style={track}>
      {options.map(opt => {
        const active = opt.key === value
        const btn: CSSProperties = {
          flex: 1,
          height: 36,
          borderRadius: 8,
          border: 'none',
          cursor: 'pointer',
          fontSize: 14,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: active ? 'var(--surface)' : 'transparent',
          color: active ? opt.color : 'var(--text-muted)',
          fontWeight: active ? 700 : 500,
          boxShadow: active ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
          transition: 'all 0.12s',
        }
        return (
          <button
            key={opt.key}
            type="button"
            style={btn}
            onClick={() => onChange(active ? null : opt.key)}
          >
            {opt.icon}
          </button>
        )
      })}
    </div>
  )
}
