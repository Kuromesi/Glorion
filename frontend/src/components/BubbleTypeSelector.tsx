import { useState, type CSSProperties } from 'react'
import { TYPE_META, type PointTypeKey } from '../utils/constants'

interface TypeOption {
  key: PointTypeKey
  icon: string
  label: string
  color: string
}

interface Props {
  value: PointTypeKey | null
  onChange: (key: PointTypeKey | null) => void
}

const TYPE_OPTIONS: TypeOption[] = Object.entries(TYPE_META).map(([key, meta]) => ({
  key: key as PointTypeKey,
  icon: meta.icon,
  label: meta.label,
  color: meta.color,
}))

const COMPACT_LIMIT = 4

export default function BubbleTypeSelector({ value, onChange }: Props) {
  const [expanded, setExpanded] = useState(false)
  const options = TYPE_OPTIONS
  const needsExpand = options.length > COMPACT_LIMIT
  const compact = options.slice(0, COMPACT_LIMIT)

  const trackStyle: CSSProperties = {
    display: 'flex',
    background: 'var(--text-05)',
    borderRadius: 10,
    padding: 3,
    gap: 2,
  }

  if (!needsExpand || !expanded) {
    return (
      <div style={trackStyle}>
        {compact.map(opt => {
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
            <button key={opt.key} type="button" style={btn} onClick={() => onChange(active ? null : opt.key)}>
              {opt.icon}
            </button>
          )
        })}
        {needsExpand && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            style={{
              flex: 0.6,
              height: 36,
              borderRadius: 8,
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: 700,
              color: 'var(--text-muted)',
              letterSpacing: '-1px',
              transition: 'background 0.12s',
            }}
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--text-08)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
            aria-label="展开更多类型"
          >
            ···
          </button>
        )}
      </div>
    )
  }

  // Expanded: 2-column grid (as many rows as needed)
  const gridStyle: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: 3,
    background: 'var(--text-05)',
    borderRadius: 10,
    padding: 3,
  }

  return (
    <div>
      <div style={gridStyle}>
        {options.map(opt => {
          const active = opt.key === value
          const cell: CSSProperties = {
            height: 34,
            borderRadius: 7,
            border: 'none',
            background: active ? 'var(--surface)' : 'transparent',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 3,
            fontSize: 12,
            fontWeight: active ? 600 : 500,
            color: active ? opt.color : 'var(--text-muted)',
            boxShadow: active ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
            transition: 'all 0.12s',
            fontFamily: 'var(--font-body)',
          }
          return (
            <button key={opt.key} type="button" style={cell} onClick={() => onChange(active ? null : opt.key)}>
              <span style={{ fontSize: 13 }}>{opt.icon}</span>
              {opt.label}
            </button>
          )
        })}
      </div>
      <button
        type="button"
        onClick={() => setExpanded(false)}
        style={{
          width: '100%',
          height: 24,
          border: 'none',
          background: 'transparent',
          cursor: 'pointer',
          fontSize: 10,
          fontWeight: 600,
          color: 'var(--text-faint)',
          marginTop: 4,
          fontFamily: 'var(--font-body)',
          transition: 'color 0.12s',
        }}
        onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-muted)')}
        onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-faint)')}
        aria-label="收起类型"
      >
        收起 ▲
      </button>
    </div>
  )
}
