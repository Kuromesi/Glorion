import { useState, type CSSProperties } from 'react'
import { useSegmentRoute } from '../hooks/use-segment-route'
import { formatDuration } from '../utils/geo-utils'
import { parseTransitRides, transferCount, type TransitRide } from '../utils/transit-legs'
import type { RouteMode } from '../utils/constants'
import './RouteDetail.css'

interface Props {
  planId: string
  fromId: string
  toId: string
  mode: RouteMode
  /** Endpoint names for the route diagram; fall back to 出发/到达 when absent. */
  fromName?: string
  toName?: string
}

// Bus is the warm road mode (brand clay); subway is the cool rail mode.
const LINE_COLOR: Record<TransitRide['kind'], string> = {
  bus: 'var(--primary)',
  subway: '#4f6ef2',
}

export default function RouteDetail({ planId, fromId, toId, mode, fromName, toName }: Props) {
  const { data, loading, error, retry } = useSegmentRoute(planId, fromId, toId, mode)
  const [expanded, setExpanded] = useState(false)

  if (loading) {
    return <div className="rd-loading">计算路线中…</div>
  }
  if (error || !data) {
    return (
      <div className="rd-error">
        <span>路线获取失败</span>
        <button className="rd-retry" onClick={retry}>
          重试
        </button>
      </div>
    )
  }

  const isTransit = mode === 'transit'
  const rides = isTransit ? parseTransitRides(data.steps) : []
  const transfers = transferCount(rides)
  const hasRides = rides.length > 0

  return (
    <div>
      <div className="rd-summary">
        <span className="rd-dur">{formatDuration(data.duration_seconds)}</span>
        {isTransit && hasRides && (
          <span className="rd-transfers">{transfers === 0 ? '直达' : `换乘 ${transfers} 次`}</span>
        )}
      </div>

      {isTransit && hasRides && (
        <>
          <button className="rd-toggle" onClick={() => setExpanded(e => !e)}>
            {expanded ? '收起乘坐方式 ▴' : '查看乘坐方式 ▾'}
          </button>
          {expanded && (
            <div className="rd-route">
              {renderTerminal('start', fromName ? `出发 · ${fromName}` : '出发')}
              {rides.map((ride, i) => (
                <RideRow key={i} ride={ride} showTransferAfter={i < rides.length - 1} />
              ))}
              {renderTerminal('end', toName ? `到达 · ${toName}` : '到达')}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function renderTerminal(which: 'start' | 'end', label: string) {
  // Terminal rail segments read as neutral (no walking detail), so both use a dashed connector.
  return (
    <div className={`rd-row ${which === 'start' ? 'rd-row--start rd-row--dashed' : ''}`}>
      <div className="rd-railcol">
        <div className="rd-term" />
      </div>
      <div className="rd-body">
        <span className="rd-endlbl">{label}</span>
      </div>
    </div>
  )
}

function RideRow({ ride, showTransferAfter }: { ride: TransitRide; showTransferAfter: boolean }) {
  const color = LINE_COLOR[ride.kind]
  return (
    <>
      <div className="rd-row" style={{ '--rd-conn': color } as CSSProperties}>
        <div className="rd-railcol">
          <div className="rd-bullet" style={{ background: color }}>
            {ride.badge}
          </div>
        </div>
        <div className="rd-body">
          <div className="rd-line1">
            <span className="rd-lname">{ride.name}</span>
            {ride.durationSeconds > 0 && (
              <span className="rd-time">{formatDuration(ride.durationSeconds)}</span>
            )}
          </div>
          {ride.direction && <div className="rd-dir">{ride.direction}</div>}
        </div>
      </div>
      {showTransferAfter && (
        <div className="rd-row rd-row--dashed">
          <div className="rd-railcol">
            <div className="rd-xnode" />
          </div>
          <div className="rd-body">
            <span className="rd-xlbl">换乘</span>
          </div>
        </div>
      )}
    </>
  )
}
