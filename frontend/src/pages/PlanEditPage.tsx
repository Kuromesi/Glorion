import { useEffect, useState, useCallback, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { plansApi } from '../api/plans'
import { pointsApi, type PlanPoint, type CreatePointRequest } from '../api/points'
import { routesApi, type PlanRoute } from '../api/routes'
import { connectionsApi } from '../api/connections'
import { mapApi, type PlaceResult } from '../api/map'
import type { TripPlan } from '../types/api'
import { useAMap } from '../hooks/use-amap'
import { useMapOverlays } from '../hooks/use-map-overlays'
import { useWeatherOverlays } from '../hooks/use-weather-overlays'
import MapPopover, { type PopoverContent } from '../components/MapPopover'
import WeatherPopover from '../components/WeatherPopover'
import type { WeatherData } from '../api/weather'
import { type MapConnection, type RouteMode } from '../utils/constants'
import SearchPanel from '../components/SearchPanel'
import SharePanel from '../components/SharePanel'
import AIChatPanel from '../components/AIChatPanel'
import PlanDrawer from '../components/PlanDrawer'
import LocateButton from '../components/LocateButton'

export default function PlanEditPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [points, setPoints] = useState<PlanPoint[]>([])
  const [showSearch, setShowSearch] = useState(false)
  const [showShare, setShowShare] = useState(false)
  const [showAI, setShowAI] = useState(false)
  const [routes, setRoutes] = useState<PlanRoute[]>([])
  const [saving, setSaving] = useState(false)
  const flashSaving = () => { setSaving(true); setTimeout(() => setSaving(false), 500) }
  const [connections, setConnections] = useState<MapConnection[]>([])
  const [, setHasEditedConnections] = useState(false)
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null)
  const [pointTypes, setPointTypes] = useState<Record<string, string>>({})
  const [popover, setPopover] = useState<(PopoverContent & { x: number; y: number }) | null>(null)
  const [weatherPopover, setWeatherPopover] = useState<{ point: PlanPoint; data: WeatherData; x: number; y: number } | null>(null)
  const popoverRef = useRef(popover)
  popoverRef.current = popover
  const weatherPopoverRef = useRef(weatherPopover)
  weatherPopoverRef.current = weatherPopover
  const overlayClickedAt = useRef(0)

  const openPopover = useCallback((p: (PopoverContent & { x: number; y: number }) | null) => {
    if (!p && popoverRef.current) overlayClickedAt.current = Date.now()
    popoverRef.current = p
    setPopover(p)
  }, [])

  const closeWeatherPopover = useCallback(() => {
    if (weatherPopoverRef.current) overlayClickedAt.current = Date.now()
    weatherPopoverRef.current = null
    setWeatherPopover(null)
  }, [])

  const { map, AMap, ready, containerRef } = useAMap({
    center: [121.4737, 31.2304],
    zoom: 13,
  })

  const handlePinClick = useCallback((pointId: string, cx: number, cy: number) => {
    overlayClickedAt.current = Date.now()
    if (connectingFrom) {
      if (pointId !== connectingFrom && id) {
        const exists = connections.some(c =>
          (c.fromId === connectingFrom && c.toId === pointId) ||
          (c.fromId === pointId && c.toId === connectingFrom),
        )
        if (!exists) {
          connectionsApi.create(id, {
            from_point_id: connectingFrom, to_point_id: pointId, mode: 'walking',
          }).then(({ data }) => {
            const c = data.data
            setConnections(prev => [...prev, { id: c.id, fromId: c.from_point_id, toId: c.to_point_id, mode: c.mode }])
            setHasEditedConnections(true)
          })
        }
      }
      setConnectingFrom(null)
      return
    }
    const point = points.find(p => p.id === pointId)
    if (!point) return
    openPopover({
      type: 'point', point,
      pointIndex: points.indexOf(point),
      pointType: pointTypes[pointId] || null,
      x: cx, y: cy,
    })
  }, [connectingFrom, connections, id, points, pointTypes, openPopover])

  const handleConnClick = useCallback((connId: string, cx: number, cy: number) => {
    overlayClickedAt.current = Date.now()
    const conn = connections.find(c => c.id === connId)
    if (!conn) return
    const from = points.find(p => p.id === conn.fromId)
    const to = points.find(p => p.id === conn.toId)
    if (!from || !to) return
    openPopover({
      type: 'connection', connId, connection: conn,
      fromPoint: from, fromIndex: points.indexOf(from),
      toPoint: to, toIndex: points.indexOf(to),
      x: cx, y: cy,
    })
  }, [connections, points, openPopover])

  useMapOverlays({
    map, AMap, ready, points, connections,
    connectingFrom, pointTypes,
    onPointClick: handlePinClick,
    onConnectionClick: handleConnClick,
  })

  const handleWeatherBadgeClick = useCallback((pointId: string, data: WeatherData, cx: number, cy: number) => {
    openPopover(null)
    const point = points.find(p => p.id === pointId)
    if (point) setWeatherPopover({ point, data, x: cx, y: cy })
  }, [points, openPopover])

  useWeatherOverlays({
    map, AMap, ready, points,
    fallbackCity: plan?.destination_city ?? '',
    onBadgeClick: handleWeatherBadgeClick,
  })

  useEffect(() => {
    if (!id) return
    plansApi.get(id).then(({ data }) => setPlan(data.data))
    pointsApi.list(id).then(({ data }) => setPoints(data.data)).catch(() => {})
    routesApi.get(id).then(({ data }) => setRoutes(data.data)).catch(() => {})
    connectionsApi.list(id).then(({ data }) => {
      const loaded: MapConnection[] = data.data.map(c => ({
        id: c.id, fromId: c.from_point_id, toId: c.to_point_id, mode: c.mode,
      }))
      if (loaded.length > 0) {
        setConnections(loaded)
        setHasEditedConnections(true)
      }
    }).catch(() => {})
  }, [id])

  useEffect(() => {
    const m = map.current
    if (!m || !AMap.current || !ready) return
    const handler = async (e: any) => {
      if (Date.now() - overlayClickedAt.current < 300) return
      if (weatherPopoverRef.current) {
        closeWeatherPopover()
        return
      }
      if (popoverRef.current) {
        openPopover(null)
        return
      }
      if (connectingFrom) {
        setConnectingFrom(null)
        return
      }
      if (!id) return
      const name = prompt('标点名称')
      if (!name) return
      const lng = e.lnglat.getLng()
      const lat = e.lnglat.getLat()
      // 逆地理编码补 city，用于缩小时的城市聚合；失败静默兜底（渲染时回退到 destination_city）
      let city: string | undefined
      try {
        const { data } = await mapApi.reverseGeocode(lng, lat)
        city = data.data.city || undefined
      } catch { /* 静默：city 保持空 */ }
      const req: CreatePointRequest = {
        day_index: 1,
        name,
        longitude: lng,
        latitude: lat,
        city,
      }
      pointsApi.create(id, req).then(({ data }) => {
        setPoints((prev) => [...prev, data.data])
        flashSaving()
      })
    }
    m.on('click', handler)
    return () => { m.off('click', handler) }
  }, [AMap, map, ready, id, connectingFrom, openPopover, closeWeatherPopover])

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const dismiss = () => {
      if (popoverRef.current) openPopover(null)
      setWeatherPopover(null)
    }
    m.on('mapmove', dismiss)
    m.on('zoomchange', dismiss)
    return () => {
      m.off('mapmove', dismiss)
      m.off('zoomchange', dismiss)
    }
  }, [map, ready, openPopover])

  const handleSearchSelect = async (place: PlaceResult) => {
    if (!id) return
    const req: CreatePointRequest = {
      day_index: 1,
      name: place.name,
      address: place.address,
      amap_poi_id: place.poi_id,
      city: place.city || undefined,
      longitude: place.longitude,
      latitude: place.latitude,
    }
    setSaving(true)
    const { data } = await pointsApi.create(id, req)
    setPoints((prev) => [...prev, data.data])
    setShowSearch(false)
    flashSaving()
  }

  const handleDeletePoint = async (pointId: string) => {
    if (!id) return
    setSaving(true)
    await pointsApi.delete(id, pointId)
    setPoints((prev) => prev.filter((p) => p.id !== pointId))
    setConnections(prev => prev.filter(c => c.fromId !== pointId && c.toId !== pointId))
    setPointTypes(prev => { const next = { ...prev }; delete next[pointId]; return next })
    openPopover(null)
    flashSaving()
  }

  const handleMoveUp = async (index: number) => {
    if (index === 0 || !id) return
    const newPoints = [...points]
    ;[newPoints[index - 1], newPoints[index]] = [newPoints[index], newPoints[index - 1]]
    setPoints(newPoints)
    setSaving(true)
    await pointsApi.reorder(id, newPoints.map((p) => p.id))
    flashSaving()
  }

  const handleMoveDown = async (index: number) => {
    if (index === points.length - 1 || !id) return
    const newPoints = [...points]
    ;[newPoints[index], newPoints[index + 1]] = [newPoints[index + 1], newPoints[index]]
    setPoints(newPoints)
    setSaving(true)
    await pointsApi.reorder(id, newPoints.map((p) => p.id))
    flashSaving()
  }

  const handleSetPointType = useCallback((pointId: string, typeKey: string | null) => {
    setPointTypes(prev => {
      if (!typeKey) { const next = { ...prev }; delete next[pointId]; return next }
      return { ...prev, [pointId]: typeKey }
    })
    setPopover(prev => {
      if (!prev || prev.type !== 'point' || prev.point.id !== pointId) return prev
      return { ...prev, pointType: typeKey }
    })
  }, [])

  const handleStartConnect = useCallback((pointId: string) => {
    setConnectingFrom(pointId)
    openPopover(null)
  }, [openPopover])

  const handleSetConnectionMode = useCallback((connId: string, mode: RouteMode) => {
    if (id) connectionsApi.update(id, connId, { mode }).catch(() => {})
    setConnections(prev => prev.map(c => c.id === connId ? { ...c, mode } : c))
    setPopover(prev => {
      if (!prev || prev.type !== 'connection' || prev.connId !== connId) return prev
      return { ...prev, connection: { ...prev.connection, mode } }
    })
  }, [id])

  const handleDeleteConnection = useCallback((connId: string) => {
    if (id) connectionsApi.delete(id, connId).catch(() => {})
    setHasEditedConnections(true)
    setConnections(prev => prev.filter(c => c.id !== connId))
    openPopover(null)
  }, [id, openPopover])

  if (!plan) return <div style={{ padding: 40, textAlign: 'center' }}>加载中...</div>

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', position: 'relative', background: '#f6f3ee' }}>
      {/* Top bar */}
      <div style={{
        position: 'absolute', top: 0, left: 12, right: 12, zIndex: 20,
        paddingTop: 48, pointerEvents: 'none',
      }}>
        <div style={{
          display: 'flex', alignItems: 'center', pointerEvents: 'auto',
          background: 'rgba(255,255,255,0.88)', backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          borderRadius: 22, padding: '6px 6px 6px 8px', gap: 8,
          boxShadow: '0 2px 12px rgba(0,0,0,0.06)',
        }}>
          <button onClick={() => navigate('/plans')} style={{
            width: 32, height: 32, borderRadius: '50%', background: 'var(--paper)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            flexShrink: 0, fontSize: 14, border: 'none', cursor: 'pointer', color: 'var(--ink)',
          }}>←</button>
          <div style={{ flex: 1, minWidth: 0, padding: '0 4px' }}>
            <div style={{
              fontSize: 13, fontWeight: 700, color: 'var(--ink)',
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>{plan.title}</div>
            <div style={{ fontSize: 10, color: 'var(--pencil)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: saving ? '#f4a825' : '#4caf50', flexShrink: 0 }} />
              {saving ? '保存中…' : '已保存'} · {points.length} 标点 ·
              <span style={{ color: plan.visibility === 'public' ? 'var(--coral)' : 'var(--forest)', fontWeight: 600 }}>
                {plan.visibility === 'public' ? '公开' : '私密'}
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0, alignItems: 'center' }}>
            <button onClick={async () => {
              if (!id || !plan) return
              const next = plan.visibility === 'public' ? 'private' : 'public'
              try {
                setSaving(true)
                const { data } = await plansApi.update(id, { visibility: next, version: plan.version })
                setPlan(data.data)
              } catch {} finally {
                flashSaving()
              }
            }} style={{
              width: 28, height: 28, borderRadius: '50%',
              background: plan.visibility === 'public' ? 'rgba(232,111,90,0.1)' : 'rgba(136,136,136,0.1)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: 'none', cursor: 'pointer',
            }}>
              {plan.visibility === 'public' ? (
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="var(--coral)" strokeWidth="1.6">
                  <circle cx="10" cy="10" r="8"/><path d="M2 10h16M10 2c2.5 2.5 3.5 5 3.5 8s-1 5.5-3.5 8c-2.5-2.5-3.5-5-3.5-8s1-5.5 3.5-8z"/>
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="#888" strokeWidth="1.6">
                  <rect x="4" y="9" width="12" height="9" rx="1"/><path d="M7 9V6a3 3 0 016 0v3"/>
                </svg>
              )}
            </button>
            <button onClick={() => setShowShare(true)} style={{
              width: 28, height: 28, borderRadius: '50%', background: 'transparent',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: 'none', cursor: 'pointer',
            }}>
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="var(--pencil)" strokeWidth="1.6"><path d="M16 11c0 3-2.7 5.5-6 5.5a6.6 6.6 0 01-2.3-.4L4 17.5l1.2-3A5.1 5.1 0 014 11c0-3 2.7-5.5 6-5.5s6 2.5 6 5.5z"/></svg>
            </button>
            <button onClick={() => setShowSearch(true)} style={{
              height: 32, padding: '0 14px', borderRadius: 16, background: 'var(--forest)',
              display: 'flex', alignItems: 'center', gap: 5,
              border: 'none', cursor: 'pointer',
              boxShadow: '0 2px 8px rgba(26,92,76,0.25)',
            }}>
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth="2.5"><path d="M10 4v12M4 10h12"/></svg>
              <span style={{ color: '#fff', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>添加地点</span>
            </button>
          </div>
        </div>
      </div>

      {/* Map */}
      <div ref={containerRef} style={{
        flex: showAI ? '0 0 40%' : '1',
        minHeight: 200,
        transition: 'flex 0.3s ease',
        position: 'relative',
      }}>
        {/* Map popover */}
        {popover && (
          <MapPopover
            content={popover}
            x={popover.x}
            y={popover.y}
            onSetPointType={handleSetPointType}
            onDeletePoint={handleDeletePoint}
            onStartConnect={handleStartConnect}
            onSetConnectionMode={handleSetConnectionMode}
            onDeleteConnection={handleDeleteConnection}
            onClose={() => openPopover(null)}
          />
        )}

        {/* Weather popover */}
        {weatherPopover && (
          <WeatherPopover
            data={weatherPopover.data}
            pointName={weatherPopover.point.name}
            x={weatherPopover.x}
            y={weatherPopover.y}
            onClose={closeWeatherPopover}
          />
        )}

        {/* Locate button */}
        {!showAI && !connectingFrom && (
          <LocateButton map={map} AMap={AMap} ready={ready} />
        )}

        {/* AI floating bubble */}
        {!showAI && !connectingFrom && (
          <button onClick={() => setShowAI(true)} style={{
            position: 'absolute', bottom: 80, right: 14, zIndex: 8,
            width: 44, height: 44, borderRadius: '50%',
            background: 'var(--forest)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: 'none', cursor: 'pointer',
            boxShadow: '0 6px 20px rgba(26,92,76,0.35)',
          }}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth="1.8">
              <path d="M4 4h12v10H8l-4 3V4z"/><path d="M7 8h6M7 11h4"/>
            </svg>
          </button>
        )}

        {/* Connecting status bar */}
        {connectingFrom && (
          <div style={{
            position: 'absolute', bottom: 12, left: 10, right: 10, zIndex: 8,
            background: 'rgba(255,255,255,0.96)', backdropFilter: 'blur(10px)',
            borderRadius: 14, padding: '8px 12px',
            display: 'flex', alignItems: 'center', gap: 8,
            boxShadow: '0 4px 16px rgba(0,0,0,0.1)',
          }}>
            <div style={{
              width: 24, height: 24, borderRadius: '50%', background: '#E86F5A',
              display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
            }}>
              <span style={{ fontSize: 12 }}>🔗</span>
            </div>
            <div style={{ flex: 1, fontSize: 11, color: '#2b2d2e' }}>
              点击另一个标点完成连线
            </div>
            <button onClick={() => setConnectingFrom(null)} style={{
              padding: '5px 14px', borderRadius: 10, background: '#f0ebe3',
              fontSize: 11, color: '#888', fontWeight: 600, border: 'none', cursor: 'pointer',
            }}>取消</button>
          </div>
        )}
      </div>

      {!showAI && (
        <PlanDrawer
          points={points}
          routes={routes}
          connections={connections}
          pointTypes={pointTypes}
          onDeletePoint={handleDeletePoint}
          onMoveUp={handleMoveUp}
          onMoveDown={handleMoveDown}
        />
      )}

      {showAI && plan && (
        <AIChatPanel
          plan={plan}
          points={points}
          onClose={() => setShowAI(false)}
          onRefreshPoints={() => {
            if (id) pointsApi.list(id).then(({ data }) => setPoints(data.data)).catch(() => {})
          }}
        />
      )}

      {showSearch && <SearchPanel onSelect={handleSearchSelect} onClose={() => setShowSearch(false)} />}
      {showShare && id && <SharePanel planId={id} onClose={() => setShowShare(false)} />}
    </div>
  )
}
