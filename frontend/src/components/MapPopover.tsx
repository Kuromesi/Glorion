import { useRef, useEffect, type CSSProperties } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import type { PlanPoint } from '../api/points'
import { haversineDistance, formatDistance } from '../utils/geo-utils'
import {
  PIN_COLORS,
  MODE_OPTIONS,
  dayColor,
  type MapConnection,
  type RouteMode,
  type PointTypeKey,
} from '../utils/constants'
import Dropdown from './Dropdown'
import RouteDetail from './RouteDetail'
import BubbleTypeSelector from './BubbleTypeSelector'
import { usePoiDetail } from '../hooks/use-poi-detail'
import { useBubbleClamp } from '../hooks/use-bubble-clamp'
import { bubblePanel, bubbleCaret } from '../utils/bubble-styles'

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
  planId: string
  x: number
  y: number
  dayCount: number
  onOpenDetail: (point: PlanPoint) => void
  onSetPointType: (pointId: string, typeKey: string | null) => void
  onSetDayIndex: (pointId: string, day: number) => void
  onStartConnect: (pointId: string) => void
  onDeletePoint: (pointId: string) => void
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
  background: 'var(--text-05)',
  color: 'var(--text-faint)',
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
  planId,
  x,
  y,
  dayCount,
  onOpenDetail,
  onSetPointType,
  onSetDayIndex,
  onStartConnect,
  onDeletePoint,
  onSetConnectionMode,
  onDeleteConnection,
  onClose,
}: Props) {
  const cardRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  // Clamp keeps the bubble fully inside the map container (which clips overflow) on both
  // axes, flipping/pinning vertically so neither top nor bottom is cut off, while the
  // caret still points at the pin. `ref` goes on the positioned shell.
  const { ref, shellLeft, shellTop, shellTransform, above, caret: caretPos } = useBubbleClamp(x, y)

  useGSAP(
    () => {
      // Animate the inner card, NOT the shell: gsap.from owns the target's transform, and
      // if it ran on the shell it would freeze the shell's positioning transform
      // (translateX(-50%)/translateY(-100%)) and clobber the clamp — clipping the bubble.
      if (cardRef.current) {
        gsap.from(cardRef.current, { scale: 0.85, autoAlpha: 0, duration: 0.2, ease: 'back.out(1.7)' })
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
  }, [ref])

  // Positioning lives on the outer shell (pure CSS, React-controlled). The visual card is a
  // separate inner node so the GSAP entrance can own its transform without touching positioning.
  const shell: CSSProperties = {
    position: 'absolute',
    left: shellLeft,
    top: shellTop,
    transform: shellTransform,
    zIndex: 100,
  }

  const card: CSSProperties = {
    position: 'relative',
    ...bubblePanel,
    padding: '12px 14px',
    minWidth: 200,
    maxWidth: 270,
  }

  const caret: CSSProperties = {
    ...bubbleCaret(above, caretPos),
  }

  const poiId = content.type === 'point' ? content.point.amap_poi_id : null
  const { detail } = usePoiDetail(poiId)

  if (content.type === 'point') {
    const { point, pointIndex, pointType } = content
    const color = PIN_COLORS[pointIndex % PIN_COLORS.length]

    return (
      <div ref={ref} style={shell}>
        <div ref={cardRef} style={card}>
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
                  color: 'var(--text)',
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
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#E8A13C' }}>
                      ★ {detail.rating.toFixed(1)}
                    </span>
                  )}
                  {detail?.cost != null && (
                    <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--primary)' }}>人均 ¥{detail.cost}</span>
                  )}
                </div>
              )}
            </div>
            <button aria-label="关闭标点菜单" onClick={onClose} style={closeBtn}>
              ×
            </button>
          </div>
          {(detail?.address || point.address) && (
            <div
              style={{
                display: 'flex',
                gap: 5,
                marginTop: 8,
                fontSize: 11,
                color: 'var(--text-muted)',
                lineHeight: 1.4,
              }}
            >
              <span>📍</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {detail?.address || point.address}
              </span>
            </div>
          )}

          {/* Type selector */}
          <div style={{ height: 1, background: 'var(--border)', margin: '10px 0 12px' }} />
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: 'var(--text-faint)',
              marginBottom: 6,
            }}
          >
            类型
          </div>
          <BubbleTypeSelector
            value={pointType as PointTypeKey | null}
            onChange={val => onSetPointType(point.id, val)}
          />

          {/* Day selector */}
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: 'var(--text-faint)',
              margin: '12px 0 6px',
            }}
          >
            所属天
          </div>
          <Dropdown
            value={String(point.day_index)}
            options={Array.from({ length: dayCount }, (_, i) => ({
              key: String(i + 1),
              label: `Day ${i + 1}`,
              icon: '',
              color: dayColor(i + 1),
            }))}
            onChange={val => {
              if (val) onSetDayIndex(point.id, Number(val))
            }}
          />

          {/* Primary action */}
          <button
            type="button"
            aria-label={`查看 ${point.name} 详情`}
            onClick={() => onOpenDetail(point)}
            style={{
              width: '100%',
              marginTop: 11,
              minHeight: 42,
              border: 'none',
              borderRadius: 10,
              background: 'var(--primary)',
              color: '#fff',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            查看详情 →
          </button>

          {/* Secondary actions — lower-frequency / destructive, so kept quiet in a footer row. */}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button
              type="button"
              aria-label={`从 ${point.name} 开始连线`}
              onClick={() => {
                onStartConnect(point.id)
                onClose()
              }}
              style={{
                flex: 1,
                minHeight: 38,
                borderRadius: 10,
                border: '1.5px solid var(--border)',
                background: 'var(--surface)',
                color: 'var(--text)',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              🔗 连接
            </button>
            <button
              type="button"
              aria-label={`删除 ${point.name}`}
              onClick={() => {
                onDeletePoint(point.id)
                onClose()
              }}
              style={{
                flex: 1,
                minHeight: 38,
                borderRadius: 10,
                border: '1px solid color-mix(in srgb, var(--error) 24%, transparent)',
                background: 'color-mix(in srgb, var(--error) 10%, transparent)',
                color: 'var(--error)',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              🗑 删除
            </button>
          </div>
        </div>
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
      <div ref={cardRef} style={card}>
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
          <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>→</span>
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
          <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 'auto' }}>~{formatDistance(dist)}</span>
          <button aria-label="关闭连线菜单" onClick={onClose} style={closeBtn}>
            ×
          </button>
        </div>

        <div style={{ display: 'flex', gap: 5, marginBottom: 8 }}>
          {MODE_OPTIONS.map(opt => {
            const active = connection.mode === opt.key
            return (
              <button
                key={opt.key}
                aria-label={opt.label}
                aria-pressed={active}
                onClick={() => {
                  if (!active) onSetConnectionMode(connId, opt.key)
                }}
                style={{
                  flex: 1,
                  padding: '7px 2px',
                  borderRadius: 9,
                  border: 'none',
                  cursor: 'pointer',
                  background: active ? 'var(--primary)' : 'var(--surface)',
                  color: active ? '#fff' : 'var(--text-muted)',
                  fontSize: 11,
                  fontWeight: 600,
                }}
              >
                <span style={{ fontSize: 15, display: 'block' }}>{opt.icon}</span>
                {opt.label}
              </button>
            )
          })}
        </div>

        <div style={{ marginBottom: 10 }}>
          <RouteDetail
            planId={planId}
            fromId={connection.fromId}
            toId={connection.toId}
            mode={connection.mode}
            fromName={fromPoint.name}
            toName={toPoint.name}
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
            background: 'color-mix(in srgb, var(--error) 10%, transparent)',
            color: 'var(--error)',
            fontSize: 11,
            fontWeight: 600,
          }}
        >
          删除连线
        </button>
      </div>
    </div>
  )
}
