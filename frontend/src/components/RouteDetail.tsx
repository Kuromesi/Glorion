import { useState, type CSSProperties } from 'react'
import { useSegmentRoute } from '../hooks/use-segment-route'
import { formatDuration } from '../utils/geo-utils'
import type { RouteMode } from '../utils/constants'

interface Props {
  planId: string
  fromId: string
  toId: string
  mode: RouteMode
}

const rideCount = (steps: { instruction: string }[]) =>
  steps.filter(s => s.instruction.startsWith('乘坐')).length

export default function RouteDetail({ planId, fromId, toId, mode }: Props) {
  const { data, loading, error, retry } = useSegmentRoute(planId, fromId, toId, mode)
  const [expanded, setExpanded] = useState(false)

  if (loading) {
    return <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 2px' }}>计算路线中…</div>
  }
  if (error || !data) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 2px' }}>
        <span style={{ fontSize: 12, color: 'var(--error)' }}>路线获取失败</span>
        <button onClick={retry} style={retryBtn}>重试</button>
      </div>
    )
  }

  const transfers = Math.max(0, rideCount(data.steps) - 1)
  const isTransit = mode === 'transit'

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, margin: '6px 2px 2px' }}>
        <span style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
          {formatDuration(data.duration_seconds)}
        </span>
        {isTransit && data.steps.length > 0 && (
          <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-muted)' }}>
            🚌 {transfers} 次换乘
          </span>
        )}
      </div>

      {isTransit && data.steps.length > 0 && (
        <div>
          <button onClick={() => setExpanded(e => !e)} style={expander}>
            查看乘坐方式 {expanded ? '▴' : '▾'}
          </button>
          {expanded && (
            <div style={{ marginTop: 8, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
              {data.steps.map((s, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 7, fontSize: 11 }}>
                  <span style={{ color: 'var(--text)' }}>{s.instruction}</span>
                  {s.duration_seconds > 0 && (
                    <span style={{ marginLeft: 'auto', color: 'var(--text-muted)', fontSize: 10 }}>
                      {formatDuration(s.duration_seconds)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const retryBtn: CSSProperties = {
  fontSize: 11, fontWeight: 600, color: 'var(--primary)',
  background: 'var(--primary-10)', border: 'none', borderRadius: 8,
  padding: '4px 10px', cursor: 'pointer',
}
const expander: CSSProperties = {
  width: '100%', marginTop: 10, padding: 8, borderRadius: 9, border: 'none',
  cursor: 'pointer', background: 'var(--primary-10)', color: 'var(--primary)',
  fontSize: 11, fontWeight: 600,
}
