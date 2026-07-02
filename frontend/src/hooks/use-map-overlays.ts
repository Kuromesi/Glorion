import { useEffect, useRef } from 'react'
import type { PlanPoint } from '../api/points'
import type { PlanRoute } from '../api/routes'
import { haversineDistance, formatDistance } from '../utils/geo-utils'
import { PIN_COLORS, MODE_OPTIONS, POINT_TYPES, type MapConnection } from '../utils/constants'

const MODE_ICONS = Object.fromEntries(MODE_OPTIONS.map(m => [m.key, m.icon]))
const TYPE_ICONS = Object.fromEntries(POINT_TYPES.map(t => [t.key, t.icon]))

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

interface UseMapOverlaysOptions {
  map: React.MutableRefObject<any>
  AMap: React.MutableRefObject<any>
  ready: boolean
  points: PlanPoint[]
  connections: MapConnection[]
  hasEditedConnections: boolean
  routes: PlanRoute[]
  connectingFrom: string | null
  pointTypes: Record<string, string>
  onPointClick: (pointId: string, containerX: number, containerY: number) => void
  onConnectionClick: (connId: string, containerX: number, containerY: number) => void
  onSegmentClick?: (fromId: string, toId: string, containerX: number, containerY: number) => void
}

export function useMapOverlays(opts: UseMapOverlaysOptions) {
  const cbRef = useRef({ onPointClick: opts.onPointClick, onConnectionClick: opts.onConnectionClick, onSegmentClick: opts.onSegmentClick })
  cbRef.current = { onPointClick: opts.onPointClick, onConnectionClick: opts.onConnectionClick, onSegmentClick: opts.onSegmentClick }

  const overlaysRef = useRef<any[]>([])
  const labelsRef = useRef<any[]>([])
  const zoomRef = useRef<any>(null)
  const prevPointsLenRef = useRef(0)
  const hasFittedRef = useRef(false)

  const { map, AMap, ready, points, connections, hasEditedConnections, routes, connectingFrom, pointTypes } = opts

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
    if (zoomRef.current) {
      M.Event?.removeListener?.(zoomRef.current)
      zoomRef.current = null
    }

    if (points.length === 0) {
      prevPointsLenRef.current = 0
      return
    }

    const pinMarkers: any[] = []

    // --- pin markers ---
    points.forEach((pt, i) => {
      const color = PIN_COLORS[i % PIN_COLORS.length]
      const isSource = connectingFrom === pt.id
      const typeKey = pointTypes[pt.id]
      const typeIcon = typeKey ? TYPE_ICONS[typeKey] : null

      let html: string
      if (isSource) {
        html = `<div style="position:relative;display:inline-flex;align-items:center;justify-content:center;user-select:none;-webkit-user-drag:none;">
          <style>@keyframes cpulse{0%,100%{transform:scale(1);opacity:.35}50%{transform:scale(1.6);opacity:0}}</style>
          <div style="position:absolute;width:40px;height:40px;border-radius:50%;background:#E86F5A;animation:cpulse 1.2s ease-out infinite;top:-5px;left:-5px;"></div>
          <div style="width:30px;height:30px;border-radius:50% 50% 50% 0;background:${color};transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;box-shadow:0 3px 8px rgba(0,0,0,.2);position:relative;z-index:1;">
            <span style="transform:rotate(45deg);color:#fff;font-weight:700;font-size:12px">${i + 1}</span>
          </div>
        </div>`
      } else {
        const opacity = connectingFrom ? 0.7 : 1
        const display = typeIcon || String(i + 1)
        const fontSize = typeIcon ? 14 : 12
        html = `<div style="width:30px;height:30px;border-radius:50% 50% 50% 0;background:${color};transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;box-shadow:0 3px 8px rgba(0,0,0,.2);opacity:${opacity};cursor:pointer;user-select:none;-webkit-user-drag:none;transition:opacity .2s;">
          <span style="transform:rotate(45deg);color:#fff;font-weight:700;font-size:${fontSize}px">${display}</span>
        </div>`
      }

      const marker = new M.Marker({
        position: [Number(pt.longitude), Number(pt.latitude)],
        content: html,
        offset: new M.Pixel(-15, -30),
        anchor: 'bottom-center',
        zIndex: 20,
        draggable: false,
        cursor: 'pointer',
        bubble: false,
      })

      const ptId = pt.id, ptLng = Number(pt.longitude), ptLat = Number(pt.latitude)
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
    interface ConnLabel { from: PlanPoint; to: PlanPoint; midLng: number; midLat: number; mode: string; connId: string }
    const connLabels: ConnLabel[] = []

    connections.forEach((conn) => {
      const from = points.find(p => p.id === conn.fromId)
      const to = points.find(p => p.id === conn.toId)
      if (!from || !to) return

      const fromLL = new M.LngLat(Number(from.longitude), Number(from.latitude))
      const toLL = new M.LngLat(Number(to.longitude), Number(to.latitude))

      const line = new M.Polyline({
        path: [fromLL, toLL],
        strokeColor: '#1A5C4C', strokeWeight: 2.5, strokeOpacity: 0.5,
        strokeStyle: 'dashed', strokeDasharray: [6, 4],
        lineJoin: 'round', lineCap: 'round',
      })
      m.add(line)
      overlaysRef.current.push(line)

      const hitLine = new M.Polyline({
        path: [fromLL, toLL],
        strokeWeight: 20, strokeOpacity: 0, cursor: 'pointer',
        zIndex: 5,
        bubble: false,
      })
      const cid = conn.id
      const hitMidLng = (Number(from.longitude) + Number(to.longitude)) / 2
      const hitMidLat = (Number(from.latitude) + Number(to.latitude)) / 2
      bindOverlayEventGuards(hitLine)
      const handleClick = createGuardedClickHandler(() => {
        const pos = m.lngLatToContainer(new M.LngLat(hitMidLng, hitMidLat))
        cbRef.current.onConnectionClick(cid, pos.x, pos.y)
      })
      hitLine.on('click', handleClick)
      m.add(hitLine)
      overlaysRef.current.push(hitLine)

      connLabels.push({
        from, to, mode: conn.mode, connId: conn.id,
        midLng: (Number(from.longitude) + Number(to.longitude)) / 2,
        midLat: (Number(from.latitude) + Number(to.latitude)) / 2,
      })
    })

    // --- default polyline (no connections, not connecting) ---
    if (connections.length === 0 && !hasEditedConnections && !connectingFrom && points.length >= 2) {
      const sorted = [...points].sort((a, b) => a.sort_order - b.sort_order)
      const route = routes.find(r => r.day_index === 1)
      if (route && route.polyline.length >= 2) {
        const path = route.polyline.map(([lng, lat]) => new M.LngLat(lng, lat))
        const pl = new M.Polyline({
          path, strokeColor: '#1A5C4C', strokeWeight: 4, strokeOpacity: 0.8,
          lineJoin: 'round', lineCap: 'round',
        })
        m.add(pl)
        overlaysRef.current.push(pl)
      } else {
        const path = sorted.map(p => new M.LngLat(Number(p.longitude), Number(p.latitude)))
        const pl = new M.Polyline({
          path, strokeColor: '#1A5C4C', strokeWeight: 2,
          strokeStyle: 'dashed', strokeDasharray: [8, 6],
          strokeOpacity: 0.3, lineJoin: 'round', lineCap: 'round',
        })
        m.add(pl)
        overlaysRef.current.push(pl)
      }
    }

    // --- segment labels ---
    const renderLabels = () => {
      if (map.current !== m) return
      clearOverlayList(labelsRef.current)
      labelsRef.current = []

      connLabels.forEach(({ from, to, midLng, midLat, mode, connId: cid }) => {
        const pxA = m.lngLatToContainer(new M.LngLat(Number(from.longitude), Number(from.latitude)))
        const pxB = m.lngLatToContainer(new M.LngLat(Number(to.longitude), Number(to.latitude)))
        const screenDist = Math.hypot(pxA.x - pxB.x, pxA.y - pxB.y)
        if (screenDist < 40) return

        const dist = haversineDistance(Number(from.latitude), Number(from.longitude), Number(to.latitude), Number(to.longitude))
        const icon = MODE_ICONS[mode] || ''

        const content = screenDist > 80
          ? `<div style="background:rgba(255,255,255,.92);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border-radius:10px;padding:3px 8px;display:flex;align-items:center;gap:4px;box-shadow:0 2px 8px rgba(0,0,0,.06);white-space:nowrap;cursor:pointer;user-select:none;-webkit-user-drag:none;"><span style="font-size:10px;">${icon}</span><span style="font-size:10px;color:#6b6860;">~${formatDistance(dist)}</span></div>`
          : `<div style="background:rgba(255,255,255,.9);border-radius:6px;padding:1px 5px;box-shadow:0 1px 4px rgba(0,0,0,.04);cursor:pointer;user-select:none;-webkit-user-drag:none;"><span style="font-size:9px;color:#6b6860;">~${formatDistance(dist)}</span></div>`

        const label = new M.Marker({ position: [midLng, midLat], content, offset: new M.Pixel(0, 0), anchor: 'center', zIndex: 10, draggable: false, cursor: 'pointer', bubble: false })
        label.setDraggable(false)
        const labelCid = cid
        const labelMidLng = midLng, labelMidLat = midLat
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

      if (connections.length === 0 && !hasEditedConnections && !connectingFrom && points.length >= 2) {
        const sorted = [...points].sort((a, b) => a.sort_order - b.sort_order)
        for (let i = 0; i < sorted.length - 1; i++) {
          const ptA = sorted[i], ptB = sorted[i + 1]
          const pxA = m.lngLatToContainer(new M.LngLat(Number(ptA.longitude), Number(ptA.latitude)))
          const pxB = m.lngLatToContainer(new M.LngLat(Number(ptB.longitude), Number(ptB.latitude)))
          if (Math.hypot(pxA.x - pxB.x, pxA.y - pxB.y) < 50) continue

          const dist = haversineDistance(Number(ptA.latitude), Number(ptA.longitude), Number(ptB.latitude), Number(ptB.longitude))
          const midLng = (Number(ptA.longitude) + Number(ptB.longitude)) / 2
          const midLat = (Number(ptA.latitude) + Number(ptB.latitude)) / 2

          const content = `<div style="background:rgba(255,255,255,.85);border-radius:6px;padding:2px 6px;box-shadow:0 1px 4px rgba(0,0,0,.04);cursor:pointer;user-select:none;-webkit-user-drag:none;"><span style="font-size:9px;color:#6b6860;">~${formatDistance(dist)}</span></div>`
          const label = new M.Marker({ position: [midLng, midLat], content, offset: new M.Pixel(0, 0), anchor: 'center', draggable: false, cursor: 'pointer', bubble: false })
          label.setDraggable(false)
          const segFromId = ptA.id, segToId = ptB.id
          const segMidLng = midLng, segMidLat = midLat
          bindOverlayEventGuards(label)
          const handleClick = createGuardedClickHandler(() => {
            const pos = m.lngLatToContainer(new M.LngLat(segMidLng, segMidLat))
            cbRef.current.onSegmentClick?.(segFromId, segToId, pos.x, pos.y)
          })
          label.on('click', handleClick)
          m.add(label)
          bindOverlayDomEventGuards(label, handleClick)
          labelsRef.current.push(label)
        }
      }
    }

    renderLabels()
    zoomRef.current = M.Event.addListener(m, 'zoomchange', renderLabels)

    const pointsChanged = points.length !== prevPointsLenRef.current
    prevPointsLenRef.current = points.length
    if (pinMarkers.length > 0 && (pointsChanged || !hasFittedRef.current)) {
      hasFittedRef.current = true
      m.setFitView(pinMarkers, false, [140, 80, 200, 80])
    }

    return () => {
      clearOverlayList(overlaysRef.current)
      clearOverlayList(labelsRef.current)
      overlaysRef.current = []
      labelsRef.current = []
      if (zoomRef.current) {
        M.Event.removeListener(zoomRef.current)
        zoomRef.current = null
      }
    }
  }, [ready, points, connections, hasEditedConnections, routes, connectingFrom, pointTypes, map, AMap])
}
