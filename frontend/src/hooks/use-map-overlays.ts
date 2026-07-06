import { useEffect, useRef } from 'react'
import type { PlanPoint } from '../api/points'
import type { AiPlanOption, PendingAiPoint } from '../api/ai'
import { haversineDistance, formatDistance } from '../utils/geo-utils'
import { escapeHtml } from '../utils/html'
import { getStoredTheme } from '../utils/theme'
import { MODE_OPTIONS, dayColor, typeMeta, TYPE_UNSET, type MapConnection } from '../utils/constants'

const MODE_ICONS = Object.fromEntries(MODE_OPTIONS.map(m => [m.key, m.icon]))

// #rrggbb (or #rgb) -> rgba() so the canvas layer can draw day-tinted lines at partial opacity.
const hexToRgba = (hex: string, alpha: number): string => {
  const h = hex.replace('#', '')
  const full =
    h.length === 3
      ? h
          .split('')
          .map(c => c + c)
          .join('')
      : h
  const n = parseInt(full, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

interface LineSegment {
  fromLL: any
  toLL: any
  color: string
  kind: 'conn' | 'preview'
}

const consumeOverlayEvent = (e: any) => {
  const originEvent = e?.originEvent ?? e
  originEvent?.stopPropagation?.()
}

const bindOverlayEventGuards = (overlay: any) => {
  ;['mousedown', 'touchstart', 'pointerdown'].forEach(eventName => {
    overlay.on?.(eventName, consumeOverlayEvent)
  })
}

const createGuardedClickHandler = (handler: () => void) => {
  let lastHandledAt = 0
  return (e: any) => {
    consumeOverlayEvent(e)
    const now = Date.now()
    if (now - lastHandledAt < 100) return
    lastHandledAt = now
    handler()
  }
}

const bindOverlayDomEventGuards = (overlay: any, onClick?: (e: Event) => void) => {
  const contentDom = overlay.getContentDom?.()
  const dom = overlay.dom ?? contentDom?.parentElement
  ;[dom, contentDom].filter(Boolean).forEach((node: HTMLElement) => {
    ;['mousedown', 'touchstart', 'pointerdown', 'dragstart'].forEach(eventName => {
      node.addEventListener(eventName, consumeOverlayEvent, { capture: true })
    })
    if (onClick) {
      node.addEventListener('click', onClick, { capture: true })
    }
  })
}

export interface PendingAiMapPoint extends PendingAiPoint {
  clientId: string
}

interface UseMapOverlaysOptions {
  map: React.MutableRefObject<any>
  AMap: React.MutableRefObject<any>
  ready: boolean
  points: PlanPoint[]
  connections: MapConnection[]
  connectingFrom: string | null
  pointTypes: Record<string, string>
  pendingAiPoints?: PendingAiMapPoint[]
  previewPlanOption?: AiPlanOption | null
  onPointClick: (pointId: string, containerX: number, containerY: number) => void
  onConnectionClick: (connId: string, containerX: number, containerY: number) => void
  onPendingAiPointAccept?: (clientId: string) => void
  onPendingAiPointReject?: (clientId: string) => void
}

export function useMapOverlays(opts: UseMapOverlaysOptions) {
  const cbRef = useRef({
    onPointClick: opts.onPointClick,
    onConnectionClick: opts.onConnectionClick,
    onPendingAiPointAccept: opts.onPendingAiPointAccept,
    onPendingAiPointReject: opts.onPendingAiPointReject,
  })
  cbRef.current = {
    onPointClick: opts.onPointClick,
    onConnectionClick: opts.onConnectionClick,
    onPendingAiPointAccept: opts.onPendingAiPointAccept,
    onPendingAiPointReject: opts.onPendingAiPointReject,
  }

  const overlaysRef = useRef<any[]>([])
  const labelsRef = useRef<any[]>([])
  const connLayerRef = useRef<any>(null)
  const rafRef = useRef<number | null>(null)
  const connMoveListenersRef = useRef<any[]>([])
  const zoomRef = useRef<any>(null)
  const prevPendingLenRef = useRef(0)
  const prevPreviewIdRef = useRef<string | null>(null)
  const hasFittedRef = useRef(false)

  const {
    map,
    AMap,
    ready,
    points,
    connections,
    connectingFrom,
    pointTypes,
    pendingAiPoints = [],
    previewPlanOption = null,
  } = opts

  useEffect(() => {
    if (!ready || !map.current || !AMap.current) return
    const M = AMap.current
    const m = map.current
    const removeOverlay = (overlay: any) => {
      M.Event?.clearListeners?.(overlay)
      if (map.current !== m || !overlay) return
      m.remove(overlay)
    }
    const clearOverlayList = (overlays: any[]) => {
      overlays.forEach(removeOverlay)
    }

    clearOverlayList(overlaysRef.current)
    overlaysRef.current = []
    clearOverlayList(labelsRef.current)
    labelsRef.current = []
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    connMoveListenersRef.current.forEach(l => M.Event?.removeListener?.(l))
    connMoveListenersRef.current = []
    if (connLayerRef.current) {
      m.remove(connLayerRef.current)
      connLayerRef.current = null
    }
    if (zoomRef.current) {
      M.Event?.removeListener?.(zoomRef.current)
      zoomRef.current = null
    }

    if (points.length === 0 && pendingAiPoints.length === 0 && !previewPlanOption) {
      prevPendingLenRef.current = 0
      prevPreviewIdRef.current = null
      return
    }

    const pinMarkers: any[] = []
    const pendingMarkers: any[] = []
    const previewMarkers: any[] = []
    const lineSegments: LineSegment[] = []
    const previewCoral = getStoredTheme() === 'dark' ? '#f0927f' : '#e86f5a'

    pendingAiPoints.forEach(pt => {
      const title = escapeHtml(pt.name)
      const subtitle = escapeHtml(pt.address || pt.city || 'AI 推荐地点')
      const html = `<div style="position:relative;width:190px;height:112px;pointer-events:auto;user-select:none;-webkit-user-drag:none;">
        <style>
          @keyframes aiCandidatePulse{0%{transform:scale(.9);opacity:.85}70%{transform:scale(1.75);opacity:0}100%{transform:scale(1.75);opacity:0}}
          @keyframes aiCandidateBlink{0%,100%{box-shadow:0 0 0 0 rgba(244,168,37,.45),0 8px 18px rgba(43,45,46,.18)}50%{box-shadow:0 0 0 8px rgba(244,168,37,0),0 8px 18px rgba(43,45,46,.18)}}
        </style>
        <div style="position:absolute;left:77px;top:0;width:36px;height:36px;border-radius:50%;background:rgba(244,168,37,.26);animation:aiCandidatePulse 1.35s ease-out infinite;"></div>
        <div style="position:absolute;left:80px;top:2px;width:30px;height:30px;border-radius:50% 50% 50% 0;background:#F4A825;transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;border:2px solid #FFFCF5;animation:aiCandidateBlink 1.2s ease-in-out infinite;">
          <span style="transform:rotate(45deg);color:#2B2D2E;font-weight:800;font-size:9px;letter-spacing:0;">AI</span>
        </div>
        <div style="position:absolute;left:0;top:42px;width:190px;background:rgba(255,252,245,.96);border:1px solid rgba(244,168,37,.55);border-radius:12px;box-shadow:0 10px 24px rgba(43,45,46,.16);padding:8px 8px 8px 10px;display:grid;grid-template-columns:1fr 34px 34px;gap:6px;align-items:center;">
          <div style="min-width:0;">
            <div style="font-size:10px;color:#8A6A16;font-weight:800;line-height:1.2;">AI 推荐地点</div>
            <div style="font-size:12px;color:#2B2D2E;font-weight:800;line-height:1.35;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${title}</div>
            <div style="font-size:10px;color:#6B6860;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${subtitle}</div>
          </div>
          <button data-action="accept" aria-label="接受 AI 推荐地点" style="width:34px;height:34px;border-radius:50%;border:none;background:#1A5C4C;color:#fff;font-size:18px;font-weight:800;line-height:34px;cursor:pointer;">✓</button>
          <button data-action="reject" aria-label="拒绝 AI 推荐地点" style="width:34px;height:34px;border-radius:50%;border:none;background:#E86F5A;color:#fff;font-size:18px;font-weight:800;line-height:34px;cursor:pointer;">×</button>
        </div>
      </div>`

      const marker = new M.Marker({
        position: [Number(pt.longitude), Number(pt.latitude)],
        content: html,
        offset: new M.Pixel(-95, -32),
        zIndex: 500,
        draggable: false,
        cursor: 'default',
        bubble: false,
      })
      const clientId = pt.clientId
      bindOverlayEventGuards(marker)
      m.add(marker)
      bindOverlayDomEventGuards(marker, event => {
        consumeOverlayEvent(event)
        const target = event.target as HTMLElement | null
        const actionNode = target?.closest?.('[data-action]') as HTMLElement | null
        const action = actionNode?.dataset.action
        if (action === 'accept') cbRef.current.onPendingAiPointAccept?.(clientId)
        if (action === 'reject') cbRef.current.onPendingAiPointReject?.(clientId)
      })
      pendingMarkers.push(marker)
      overlaysRef.current.push(marker)
    })

    const previewPoints = (previewPlanOption?.points ?? []).filter(
      pt => Number.isFinite(pt.longitude) && Number.isFinite(pt.latitude),
    )

    for (let i = 0; i < previewPoints.length - 1; i++) {
      const a = previewPoints[i]
      const b = previewPoints[i + 1]
      lineSegments.push({
        fromLL: new M.LngLat(Number(a.longitude), Number(a.latitude)),
        toLL: new M.LngLat(Number(b.longitude), Number(b.latitude)),
        color: previewCoral,
        kind: 'preview',
      })
    }

    previewPoints.forEach((pt, index) => {
      const title = escapeHtml(pt.name)
      const html = `<div style="position:relative;width:118px;height:72px;pointer-events:none;user-select:none;-webkit-user-drag:none;">
        <div style="position:absolute;left:42px;top:0;width:34px;height:34px;border-radius:50% 50% 50% 0;background:rgba(232,111,90,.88);transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;border:2px solid rgba(255,255,255,.96);box-shadow:0 8px 18px rgba(43,45,46,.2);outline:7px solid rgba(232,111,90,.18);">
          <span style="transform:rotate(45deg);color:#fff;font-weight:900;font-size:11px;letter-spacing:0;">${index + 1}</span>
        </div>
        <div style="position:absolute;left:0;right:0;top:42px;text-align:center;">
          <span style="display:inline-block;max-width:118px;background:rgba(255,255,255,.92);border:1px solid rgba(232,111,90,.28);border-radius:9px;padding:3px 7px;color:#7A3328;font-size:11px;font-weight:800;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 6px 14px rgba(43,45,46,.12);">${title}</span>
        </div>
      </div>`

      const marker = new M.Marker({
        position: [Number(pt.longitude), Number(pt.latitude)],
        content: html,
        offset: new M.Pixel(-59, -34),
        zIndex: 90,
        draggable: false,
        cursor: 'default',
        bubble: false,
      })
      m.add(marker)
      previewMarkers.push(marker)
      overlaysRef.current.push(marker)
    })

    // --- pin markers ---
    points.forEach(pt => {
      const isSource = connectingFrom === pt.id
      const typeKey = pointTypes[pt.id] ?? pt.point_type
      const tm = typeMeta(typeKey)
      const outer = dayColor(pt.day_index || 1)
      const innerColor = tm?.color ?? TYPE_UNSET.color
      const innerIcon = tm?.icon ?? TYPE_UNSET.icon
      const opacity = connectingFrom && !isSource ? 0.7 : 1

      const halo = `<div style="width:38px;height:38px;border-radius:50%;background:${outer};display:flex;align-items:center;justify-content:center;box-shadow:0 5px 14px -3px rgba(43,45,46,.4);opacity:${opacity};cursor:pointer;user-select:none;-webkit-user-drag:none;transition:opacity .2s;"><div style="width:25px;height:25px;border-radius:50%;background:${innerColor};display:flex;align-items:center;justify-content:center;font-size:13px;border:2px solid rgba(255,255,255,.9)">${innerIcon}</div></div>`

      let html: string
      if (isSource) {
        html = `<div style="position:relative;display:inline-flex;align-items:center;justify-content:center;user-select:none;-webkit-user-drag:none;">
          <style>@keyframes cpulse{0%,100%{transform:scale(1);opacity:.35}50%{transform:scale(1.7);opacity:0}}</style>
          <div style="position:absolute;width:48px;height:48px;border-radius:50%;background:#E86F5A;animation:cpulse 1.2s ease-out infinite;"></div>
          <div style="position:relative;z-index:1;">${halo}</div>
        </div>`
      } else {
        html = halo
      }

      const marker = new M.Marker({
        position: [Number(pt.longitude), Number(pt.latitude)],
        content: html,
        offset: new M.Pixel(0, 0),
        anchor: 'center',
        zIndex: 20,
        draggable: false,
        cursor: 'pointer',
        bubble: false,
      })

      const ptId = pt.id,
        ptLng = Number(pt.longitude),
        ptLat = Number(pt.latitude)
      bindOverlayEventGuards(marker)
      const handleClick = createGuardedClickHandler(() => {
        const pos = m.lngLatToContainer(new M.LngLat(ptLng, ptLat))
        cbRef.current.onPointClick(ptId, pos.x, pos.y)
      })
      marker.on('click', handleClick)

      m.add(marker)
      bindOverlayDomEventGuards(marker, handleClick)
      pinMarkers.push(marker)
      overlaysRef.current.push(marker)
    })

    // --- connection polylines ---
    interface ConnLabel {
      from: PlanPoint
      to: PlanPoint
      midLng: number
      midLat: number
      mode: string
      connId: string
      color: string
    }
    const connLabels: ConnLabel[] = []

    connections.forEach(conn => {
      const from = points.find(p => p.id === conn.fromId)
      const to = points.find(p => p.id === conn.toId)
      if (!from || !to) return

      const fromLL = new M.LngLat(Number(from.longitude), Number(from.latitude))
      const toLL = new M.LngLat(Number(to.longitude), Number(to.latitude))
      const connColor = dayColor(from.day_index || 1)

      lineSegments.push({ fromLL, toLL, color: connColor, kind: 'conn' })

      const hitLine = new M.Polyline({
        path: [fromLL, toLL],
        strokeWeight: 20,
        strokeOpacity: 0,
        cursor: 'pointer',
        zIndex: 5,
        bubble: false,
      })
      const cid = conn.id
      const hitMidLng = (Number(from.longitude) + Number(to.longitude)) / 2
      const hitMidLat = (Number(from.latitude) + Number(to.latitude)) / 2
      bindOverlayEventGuards(hitLine)
      // Polyline is a canvas overlay without DOM nodes, so it cannot block map drag with capture-phase listeners like markers.
      // Touching a line can start map panning, making the line appear to follow the finger, so temporarily disable map drag during the gesture.
      const suppressMapDragDuringGesture = () => {
        m.setStatus({ dragEnable: false })
        const restore = () => {
          m.setStatus({ dragEnable: true })
          document.removeEventListener('mouseup', restore, true)
          document.removeEventListener('touchend', restore, true)
          document.removeEventListener('touchcancel', restore, true)
        }
        document.addEventListener('mouseup', restore, true)
        document.addEventListener('touchend', restore, true)
        document.addEventListener('touchcancel', restore, true)
      }
      hitLine.on('mousedown', suppressMapDragDuringGesture)
      hitLine.on('touchstart', suppressMapDragDuringGesture)
      const handleClick = createGuardedClickHandler(() => {
        const pos = m.lngLatToContainer(new M.LngLat(hitMidLng, hitMidLat))
        cbRef.current.onConnectionClick(cid, pos.x, pos.y)
      })
      hitLine.on('click', handleClick)
      m.add(hitLine)
      overlaysRef.current.push(hitLine)

      connLabels.push({
        from,
        to,
        mode: conn.mode,
        connId: conn.id,
        color: connColor,
        midLng: (Number(from.longitude) + Number(to.longitude)) / 2,
        midLat: (Number(from.latitude) + Number(to.latitude)) / 2,
      })
    })

    // --- animated connection canvas (flowing dashes + gliding chevrons, day-tinted) ---
    // AMap 2.0 Polyline is a canvas overlay with no dash offset, so real "flow" needs a
    // CustomLayer we repaint ourselves. lngLatToContainer reprojects every frame so the
    // lines stay glued to the map through pan/zoom; rAF advances the dash/chevron phase.
    if (lineSegments.length > 0) {
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
      const dpr = window.devicePixelRatio > 1 ? 2 : 1
      const canvas = document.createElement('canvas')
      canvas.style.pointerEvents = 'none'
      const ctx = canvas.getContext('2d')
      let phase = 0

      if (ctx) {
        const drawChevron = (cx: number, cy: number, ang: number, color: string) => {
          const s = 3.4
          ctx.save()
          ctx.translate(cx, cy)
          ctx.rotate(ang)
          ctx.beginPath()
          ctx.moveTo(-s, -s)
          ctx.lineTo(s * 0.7, 0)
          ctx.lineTo(-s, s)
          ctx.lineWidth = 1.6
          ctx.strokeStyle = color
          ctx.stroke()
          ctx.restore()
        }

        const drawSeg = (seg: LineSegment) => {
          const a = m.lngLatToContainer(seg.fromLL)
          const b = m.lngLatToContainer(seg.toLL)
          const dx = b.x - a.x
          const dy = b.y - a.y
          const len = Math.hypot(dx, dy)
          if (len < 2) return
          const isPreview = seg.kind === 'preview'

          // soft halo underlay gives the line a little depth against busy map tiles
          ctx.setLineDash([])
          ctx.lineWidth = 7
          ctx.strokeStyle = hexToRgba(seg.color, 0.14)
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.stroke()

          // marching dashes, flowing from -> to
          ctx.setLineDash([6, 5])
          ctx.lineDashOffset = -phase
          ctx.lineWidth = isPreview ? 3 : 2.6
          ctx.strokeStyle = hexToRgba(seg.color, isPreview ? 0.9 : 0.92)
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.stroke()
          ctx.setLineDash([])

          // chevrons gliding toward the destination reinforce direction
          const ang = Math.atan2(dy, dx)
          const gap = 48
          const chevColor = hexToRgba(seg.color, 0.9)
          for (let d = (phase % gap) + 10; d < len - 12; d += gap) {
            const t = d / len
            drawChevron(a.x + dx * t, a.y + dy * t, ang, chevColor)
          }
        }

        const draw = () => {
          const size = m.getSize()
          const w = size.width
          const h = size.height
          if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
            canvas.width = w * dpr
            canvas.height = h * dpr
            canvas.style.width = `${w}px`
            canvas.style.height = `${h}px`
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          ctx.clearRect(0, 0, w, h)
          ctx.lineCap = 'round'
          ctx.lineJoin = 'round'
          lineSegments.forEach(drawSeg)
          if (!reduceMotion) phase = (phase + 0.55) % 1_000_000
        }

        const layer = new M.CustomLayer(canvas, { zIndex: 12, render: draw })
        m.add(layer)
        connLayerRef.current = layer

        if (reduceMotion) {
          draw()
        } else {
          const tick = () => {
            draw()
            rafRef.current = requestAnimationFrame(tick)
          }
          const startRaf = () => {
            if (rafRef.current === null) rafRef.current = requestAnimationFrame(tick)
          }
          const stopRaf = () => {
            if (rafRef.current !== null) {
              cancelAnimationFrame(rafRef.current)
              rafRef.current = null
            }
          }
          // During a pan/zoom gesture lngLatToContainer lags the in-flight view transform,
          // so a self-driven rAF would paint the lines at stale positions (markers don't drift
          // because AMap repositions them itself). Pause our animation while the map moves and
          // let AMap's own render() keep the canvas glued; resume once the move (incl. inertia)
          // settles on moveend/zoomend.
          connMoveListenersRef.current = [
            M.Event.addListener(m, 'movestart', stopRaf),
            M.Event.addListener(m, 'zoomstart', stopRaf),
            M.Event.addListener(m, 'dragstart', stopRaf),
            M.Event.addListener(m, 'moveend', startRaf),
            M.Event.addListener(m, 'zoomend', startRaf),
          ]
          rafRef.current = requestAnimationFrame(tick)
        }
      }
    }

    // --- segment labels ---
    const renderLabels = () => {
      if (map.current !== m) return
      clearOverlayList(labelsRef.current)
      labelsRef.current = []

      connLabels.forEach(({ from, to, midLng, midLat, mode, connId: cid, color }) => {
        const pxA = m.lngLatToContainer(new M.LngLat(Number(from.longitude), Number(from.latitude)))
        const pxB = m.lngLatToContainer(new M.LngLat(Number(to.longitude), Number(to.latitude)))
        const screenDist = Math.hypot(pxA.x - pxB.x, pxA.y - pxB.y)
        if (screenDist < 40) return

        const dist = haversineDistance(
          Number(from.latitude),
          Number(from.longitude),
          Number(to.latitude),
          Number(to.longitude),
        )
        const icon = MODE_ICONS[mode] || ''
        const dot = `<span style="width:6px;height:6px;border-radius:50%;background:${color};flex-shrink:0;"></span>`

        const content =
          screenDist > 80
            ? `<div style="background:var(--glass-bg);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid var(--glass-border);border-radius:10px;padding:3px 8px;display:flex;align-items:center;gap:5px;box-shadow:0 3px 10px rgba(0,0,0,.10);white-space:nowrap;cursor:pointer;user-select:none;-webkit-user-drag:none;">${dot}<span style="font-size:10px;line-height:1;">${icon}</span><span style="font-size:10px;font-weight:600;color:var(--pencil);">~${formatDistance(dist)}</span></div>`
            : `<div style="background:var(--glass-bg);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid var(--glass-border);border-radius:8px;padding:2px 6px;display:flex;align-items:center;gap:4px;box-shadow:0 2px 6px rgba(0,0,0,.08);cursor:pointer;user-select:none;-webkit-user-drag:none;">${dot}<span style="font-size:9px;font-weight:600;color:var(--pencil);">~${formatDistance(dist)}</span></div>`

        const label = new M.Marker({
          position: [midLng, midLat],
          content,
          offset: new M.Pixel(0, 0),
          anchor: 'center',
          zIndex: 10,
          draggable: false,
          cursor: 'pointer',
          bubble: false,
        })
        label.setDraggable(false)
        const labelCid = cid
        const labelMidLng = midLng,
          labelMidLat = midLat
        bindOverlayEventGuards(label)
        const handleClick = createGuardedClickHandler(() => {
          const pos = m.lngLatToContainer(new M.LngLat(labelMidLng, labelMidLat))
          cbRef.current.onConnectionClick(labelCid, pos.x, pos.y)
        })
        label.on('click', handleClick)
        m.add(label)
        bindOverlayDomEventGuards(label, handleClick)
        labelsRef.current.push(label)
      })

      // Preview route: show the straight-line distance between consecutive stops.
      for (let i = 0; i < previewPoints.length - 1; i++) {
        const from = previewPoints[i]
        const to = previewPoints[i + 1]
        const fromLat = Number(from.latitude),
          fromLng = Number(from.longitude)
        const toLat = Number(to.latitude),
          toLng = Number(to.longitude)

        const pxA = m.lngLatToContainer(new M.LngLat(fromLng, fromLat))
        const pxB = m.lngLatToContainer(new M.LngLat(toLng, toLat))
        const screenDist = Math.hypot(pxA.x - pxB.x, pxA.y - pxB.y)
        if (screenDist < 36) continue

        const dist = haversineDistance(fromLat, fromLng, toLat, toLng)
        const midLng = (fromLng + toLng) / 2
        const midLat = (fromLat + toLat) / 2

        const content = `<div style="background:var(--glass-bg);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid color-mix(in srgb, var(--coral) 32%, var(--glass-border));border-radius:10px;padding:2px 8px;display:flex;align-items:center;gap:5px;box-shadow:0 3px 10px rgba(43,45,46,.10);white-space:nowrap;pointer-events:none;user-select:none;-webkit-user-drag:none;"><span style="width:6px;height:6px;border-radius:50%;background:var(--coral);flex-shrink:0;"></span><span style="font-size:10px;font-weight:700;color:var(--coral);">~${formatDistance(dist)}</span></div>`

        const label = new M.Marker({
          position: [midLng, midLat],
          content,
          offset: new M.Pixel(0, 0),
          anchor: 'center',
          zIndex: 11,
          draggable: false,
          cursor: 'default',
          bubble: false,
        })
        m.add(label)
        labelsRef.current.push(label)
      }
    }

    renderLabels()
    zoomRef.current = M.Event.addListener(m, 'zoomchange', renderLabels)

    // Auto-fit only on first load or when an AI candidate point is added.
    // Accept/reject candidate points and manual point creation do not move the camera because pendingIncreased is false.
    const pendingIncreased = pendingAiPoints.length > prevPendingLenRef.current
    const previewId = previewPlanOption?.id ?? null
    const previewChanged = previewId !== prevPreviewIdRef.current
    prevPendingLenRef.current = pendingAiPoints.length
    prevPreviewIdRef.current = previewId
    const fitMarkers = [...pinMarkers, ...pendingMarkers, ...previewMarkers]
    if (fitMarkers.length > 0 && (pendingIncreased || previewChanged || !hasFittedRef.current)) {
      hasFittedRef.current = true
      // maxZoom caps how far a single/tightly-clustered plan zooms in, so a one-point
      // plan lands at neighborhood level instead of the deepest street zoom.
      m.setFitView(fitMarkers, false, [140, 80, 200, 80], 16)
    }

    return () => {
      clearOverlayList(overlaysRef.current)
      clearOverlayList(labelsRef.current)
      overlaysRef.current = []
      labelsRef.current = []
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      connMoveListenersRef.current.forEach(l => M.Event.removeListener(l))
      connMoveListenersRef.current = []
      if (connLayerRef.current) {
        m.remove(connLayerRef.current)
        connLayerRef.current = null
      }
      if (zoomRef.current) {
        M.Event.removeListener(zoomRef.current)
        zoomRef.current = null
      }
    }
  }, [ready, points, connections, connectingFrom, pointTypes, pendingAiPoints, previewPlanOption, map, AMap])
}
