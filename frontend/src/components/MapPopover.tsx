import { useRef, useEffect, useState, type CSSProperties } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import type { PlanPoint } from '../api/points'
import { haversineDistance, formatDistance } from '../utils/geo-utils'
import { PIN_COLORS, POINT_TYPES, MODE_OPTIONS, type MapConnection, type RouteMode } from '../utils/constants'
import Dropdown from './Dropdown'

gsap.registerPlugin(useGSAP)

export type PopoverContent =
  | { type: 'point'; point: PlanPoint; pointIndex: number; pointType: string | null }
  | {
      type: 'connection'
      connId: string
      connection: MapConnection
      fromPoint: PlanPoint
      fromIndex: number
      toPoint: PlanPoint
      toIndex: number
    }

interface Props {
  content: PopoverContent
  x: number
  y: number
  onSetPointType: (pointId: string, typeKey: string | null) => void
  onDeletePoint: (pointId: string) => void
  onStartConnect: (pointId: string) => void
  onSetConnectionMode: (connId: string, mode: RouteMode) => void
  onDeleteConnection: (connId: string) => void
  onClose: () => void
}

const closeBtn: CSSProperties = {
  width: 44, height: 44, borderRadius: '50%', border: 'none', cursor: 'pointer',
  background: 'rgba(0,0,0,0.05)', color: '#c4bfb4',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  fontSize: 13, fontWeight: 400, flexShrink: 0, lineHeight: 1,
}

export default function MapPopover({
  content, x, y,
  onSetPointType, onDeletePoint, onStartConnect,
  onSetConnectionMode, onDeleteConnection, onClose,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const [above, setAbove] = useState(true)

  useEffect(() => { setAbove(y > 140) }, [y])

  useGSAP(() => {
    if (ref.current) {
      gsap.from(ref.current, { scale: 0.85, autoAlpha: 0, duration: 0.2, ease: 'back.out(1.7)' })
    }
  }, { scope: ref })

  useEffect(() => {
    const skipRef = { current: true }
    requestAnimationFrame(() => { skipRef.current = false })
    const handler = (e: MouseEvent) => {
      if (skipRef.current) return
      if (ref.current && !ref.current.contains(e.target as Node)) onCloseRef.current()
    }
    const keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('keydown', keyHandler)
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('keydown', keyHandler)
    }
  }, [])

  const shell: CSSProperties = {
    position: 'absolute',
    left: x,
    top: above ? y - 44 : y + 14,
    transform: `translateX(-50%)${above ? ' translateY(-100%)' : ''}`,
    zIndex: 100,
    background: 'rgba(255,255,255,0.95)',
    backdropFilter: 'blur(14px)',
    WebkitBackdropFilter: 'blur(14px)',
    borderRadius: 14,
    padding: '10px 12px',
    boxShadow: '0 4px 24px rgba(0,0,0,0.09), 0 1px 3px rgba(0,0,0,0.04)',
    minWidth: 200, maxWidth: 270,
  }

  const caret: CSSProperties = {
    position: 'absolute', left: '50%', transform: 'translateX(-50%)',
    width: 0, height: 0,
    ...(above
      ? { bottom: -7, borderLeft: '8px solid transparent', borderRight: '8px solid transparent', borderTop: '8px solid rgba(255,255,255,0.95)' }
      : { top: -7, borderLeft: '8px solid transparent', borderRight: '8px solid transparent', borderBottom: '8px solid rgba(255,255,255,0.95)' }),
  }

  if (content.type === 'point') {
    const { point, pointIndex, pointType } = content
    const color = PIN_COLORS[pointIndex % PIN_COLORS.length]

    return (
      <div ref={ref} style={shell}>
        <div style={caret} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <div style={{
            width: 22, height: 22, borderRadius: '50%', background: color,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: '#fff', fontSize: 10, fontWeight: 700, flexShrink: 0,
          }}>{pointIndex + 1}</div>
          <div style={{
            fontSize: 13, fontWeight: 600, color: '#2b2d2e',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1,
          }}>{point.name}</div>
          <button aria-label="关闭标点菜单" onClick={onClose} style={closeBtn}>×</button>
        </div>

        <div style={{ marginBottom: 10 }}>
          <Dropdown
            value={pointType}
            options={POINT_TYPES}
            onChange={val => onSetPointType(point.id, val)}
          />
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button aria-label={`连接 ${point.name}`} onClick={() => { onStartConnect(point.id); onClose() }} style={{
            flex: 1, minHeight: 44, padding: '0 12px', borderRadius: 10, border: 'none', cursor: 'pointer',
            background: '#1A5C4C', color: '#fff', fontSize: 11, fontWeight: 600,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
          }}>🔗 连接</button>
          <button aria-label={`删除 ${point.name}`} onClick={() => { onDeletePoint(point.id); onClose() }} style={{
            minHeight: 44, padding: '0 12px', borderRadius: 10, border: 'none', cursor: 'pointer',
            background: 'rgba(232,111,90,0.08)', color: '#E86F5A', fontSize: 11, fontWeight: 600,
          }}>删除</button>
        </div>
      </div>
    )
  }

  const { connId, connection, fromPoint, fromIndex, toPoint, toIndex } = content
  const dist = haversineDistance(
    Number(fromPoint.latitude), Number(fromPoint.longitude),
    Number(toPoint.latitude), Number(toPoint.longitude),
  )

  return (
    <div ref={ref} style={shell}>
      <div style={caret} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
        <div style={{
          width: 18, height: 18, borderRadius: '50%',
          background: PIN_COLORS[fromIndex % PIN_COLORS.length],
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: '#fff', fontSize: 9, fontWeight: 700,
        }}>{fromIndex + 1}</div>
        <span style={{ fontSize: 11, color: '#c4bfb4' }}>→</span>
        <div style={{
          width: 18, height: 18, borderRadius: '50%',
          background: PIN_COLORS[toIndex % PIN_COLORS.length],
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: '#fff', fontSize: 9, fontWeight: 700,
        }}>{toIndex + 1}</div>
        <span style={{ fontSize: 11, color: '#6b6860', marginLeft: 'auto' }}>~{formatDistance(dist)}</span>
        <button aria-label="关闭连线菜单" onClick={onClose} style={closeBtn}>×</button>
      </div>

      <div style={{ marginBottom: 10 }}>
        <Dropdown
          value={connection.mode}
          options={MODE_OPTIONS}
          onChange={val => { if (val) onSetConnectionMode(connId, val) }}
        />
      </div>

      <button aria-label="删除连线" onClick={() => { onDeleteConnection(connId); onClose() }} style={{
        width: '100%', minHeight: 44, padding: '0 12px', borderRadius: 10, border: 'none', cursor: 'pointer',
        background: 'rgba(232,111,90,0.08)', color: '#E86F5A', fontSize: 11, fontWeight: 600,
      }}>删除连线</button>
    </div>
  )
}
