import { useRef, useEffect, useState, type CSSProperties } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import type { PlanPoint } from '../api/points'
import { haversineDistance, formatDistance } from '../utils/geo-utils'
import { PIN_COLORS, MODE_OPTIONS, type MapConnection, type RouteMode } from '../utils/constants'
import Dropdown from './Dropdown'
import { usePoiDetail } from '../hooks/use-poi-detail'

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
  onOpenDetail: (point: PlanPoint) => void
  onSetConnectionMode: (connId: string, mode: RouteMode) => void
  onDeleteConnection: (connId: string) => void
  onClose: () => void
}

const closeBtn: CSSProperties = {
  width: 26,
  height: 26,
  borderRadius: '50%',
  border: 'none',
  cursor: 'pointer',
  background: 'rgba(0,0,0,0.05)',
  color: '#c4bfb4',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 16,
  fontWeight: 400,
  flexShrink: 0,
  lineHeight: 1,
}

export default function MapPopover({
  content,
  x,
  y,
  onOpenDetail,
  onSetConnectionMode,
  onDeleteConnection,
  onClose,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const [above, setAbove] = useState(true)

  useEffect(() => {
    setAbove(y > 140)
  }, [y])

  useGSAP(
    () => {
      if (ref.current) {
        gsap.from(ref.current, { scale: 0.85, autoAlpha: 0, duration: 0.2, ease: 'back.out(1.7)' })
      }
    },
    { scope: ref },
  )

  useEffect(() => {
    const skipRef = { current: true }
    requestAnimationFrame(() => {
      skipRef.current = false
    })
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
    minWidth: 200,
    maxWidth: 270,
  }

  const caret: CSSProperties = {
    position: 'absolute',
    left: '50%',
    transform: 'translateX(-50%)',
    width: 0,
    height: 0,
    ...(above
      ? {
          bottom: -7,
          borderLeft: '8px solid transparent',
          borderRight: '8px solid transparent',
          borderTop: '8px solid rgba(255,255,255,0.95)',
        }
      : {
          top: -7,
          borderLeft: '8px solid transparent',
          borderRight: '8px solid transparent',
          borderBottom: '8px solid rgba(255,255,255,0.95)',
        }),
  }

  const poiId = content.type === 'point' ? content.point.amap_poi_id : null
  const { detail } = usePoiDetail(poiId)

  if (content.type === 'point') {
    const { point, pointIndex } = content
    const color = PIN_COLORS[pointIndex % PIN_COLORS.length]

    return (
      <div ref={ref} style={shell}>
        <div style={caret} />
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <div
            style={{
              width: 22,
              height: 22,
              borderRadius: '50%',
              background: color,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              fontSize: 10,
              fontWeight: 700,
              flexShrink: 0,
              marginTop: 1,
            }}
          >
            {pointIndex + 1}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: '#2b2d2e',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {point.name}
            </div>
            {(detail?.rating != null || detail?.cost != null) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                {detail?.rating != null && (
                  <span style={{ fontSize: 12, fontWeight: 800, color: '#E8A13C' }}>★ {detail.rating.toFixed(1)}</span>
                )}
                {detail?.cost != null && (
                  <span style={{ fontSize: 12, fontWeight: 800, color: '#1A5C4C' }}>人均 ¥{detail.cost}</span>
                )}
              </div>
            )}
          </div>
          <button aria-label="关闭标点菜单" onClick={onClose} style={closeBtn}>
            ×
          </button>
        </div>
        {(detail?.address || point.address) && (
          <div style={{ display: 'flex', gap: 5, marginTop: 8, fontSize: 11, color: '#6b6860', lineHeight: 1.4 }}>
            <span>📍</span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {detail?.address || point.address}
            </span>
          </div>
        )}
        <button
          type="button"
          aria-label={`查看 ${point.name} 详情`}
          onClick={() => onOpenDetail(point)}
          style={{
            width: '100%',
            marginTop: 11,
            minHeight: 40,
            border: 'none',
            borderRadius: 10,
            background: '#1A5C4C',
            color: '#fff',
            fontSize: 12,
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          查看详情 →
        </button>
      </div>
    )
  }

  const { connId, connection, fromPoint, fromIndex, toPoint, toIndex } = content
  const dist = haversineDistance(
    Number(fromPoint.latitude),
    Number(fromPoint.longitude),
    Number(toPoint.latitude),
    Number(toPoint.longitude),
  )

  return (
    <div ref={ref} style={shell}>
      <div style={caret} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
        <div
          style={{
            width: 18,
            height: 18,
            borderRadius: '50%',
            background: PIN_COLORS[fromIndex % PIN_COLORS.length],
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            fontSize: 9,
            fontWeight: 700,
          }}
        >
          {fromIndex + 1}
        </div>
        <span style={{ fontSize: 11, color: '#c4bfb4' }}>→</span>
        <div
          style={{
            width: 18,
            height: 18,
            borderRadius: '50%',
            background: PIN_COLORS[toIndex % PIN_COLORS.length],
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            fontSize: 9,
            fontWeight: 700,
          }}
        >
          {toIndex + 1}
        </div>
        <span style={{ fontSize: 11, color: '#6b6860', marginLeft: 'auto' }}>~{formatDistance(dist)}</span>
        <button aria-label="关闭连线菜单" onClick={onClose} style={closeBtn}>
          ×
        </button>
      </div>

      <div style={{ marginBottom: 10 }}>
        <Dropdown
          value={connection.mode}
          options={MODE_OPTIONS}
          onChange={val => {
            if (val) onSetConnectionMode(connId, val)
          }}
        />
      </div>

      <button
        aria-label="删除连线"
        onClick={() => {
          onDeleteConnection(connId)
          onClose()
        }}
        style={{
          width: '100%',
          minHeight: 44,
          padding: '0 12px',
          borderRadius: 10,
          border: 'none',
          cursor: 'pointer',
          background: 'rgba(232,111,90,0.08)',
          color: '#E86F5A',
          fontSize: 11,
          fontWeight: 600,
        }}
      >
        删除连线
      </button>
    </div>
  )
}
