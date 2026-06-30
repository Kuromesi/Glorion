import { useEffect, useState, useRef, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { plansApi } from '../api/plans'
import { pointsApi, type PlanPoint, type CreatePointRequest } from '../api/points'
import { routesApi, type PlanRoute } from '../api/routes'
import { type PlaceResult } from '../api/map'
import type { TripPlan } from '../types/api'
import { useAMap } from '../hooks/use-amap'
import SearchPanel from '../components/SearchPanel'
import SharePanel from '../components/SharePanel'

const PIN_COLORS = ['#E86F5A', '#1A5C4C', '#5BA4B5', '#F0C27F', '#9B59B6', '#3498DB']

export default function PlanEditPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [points, setPoints] = useState<PlanPoint[]>([])
  const [showSearch, setShowSearch] = useState(false)
  const [showShare, setShowShare] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [routes, setRoutes] = useState<PlanRoute[]>([])
  const [routeMode, setRouteMode] = useState<'walking' | 'driving' | 'transit' | 'bicycling'>('walking')
  const [saved, setSaved] = useState(false)
  const [calculating, setCalculating] = useState(false)
  const markersRef = useRef<any[]>([])
  const polylineRef = useRef<any>(null)

  const { map, AMap, ready, containerRef } = useAMap({
    center: [121.4737, 31.2304],
    zoom: 13,
  })

  useEffect(() => {
    if (!id) return
    plansApi.get(id).then(({ data }) => setPlan(data.data))
    pointsApi.list(id).then(({ data }) => setPoints(data.data)).catch(() => {})
    routesApi.get(id).then(({ data }) => setRoutes(data.data)).catch(() => {})
  }, [id])

  const renderMarkers = useCallback(() => {
    if (!map.current || !AMap.current) return
    const M = AMap.current

    markersRef.current.forEach((m) => map.current.remove(m))
    markersRef.current = []
    if (polylineRef.current) {
      map.current.remove(polylineRef.current)
      polylineRef.current = null
    }

    if (points.length === 0) return

    const path: [number, number][] = []
    points.forEach((pt, i) => {
      const color = PIN_COLORS[i % PIN_COLORS.length]
      const marker = new M.Marker({
        position: [Number(pt.longitude), Number(pt.latitude)],
        content: `<div style="
          width:30px;height:30px;border-radius:50% 50% 50% 0;
          background:${color};transform:rotate(-45deg);
          display:flex;align-items:center;justify-content:center;
          box-shadow:0 3px 8px rgba(0,0,0,0.2);
        "><span style="transform:rotate(45deg);color:#fff;font-weight:700;font-size:12px">${i + 1}</span></div>`,
        offset: new M.Pixel(-15, -30),
        anchor: 'bottom-center',
      })

      map.current.add(marker)
      markersRef.current.push(marker)
      path.push([Number(pt.longitude), Number(pt.latitude)])
    })

    // Draw route polyline from API (if available), otherwise simple dashed line
    const currentRoute = routes.find(r => r.day_index === 1)
    if (currentRoute && currentRoute.polyline.length >= 2) {
      const routePath = currentRoute.polyline.map(([lng, lat]) => new M.LngLat(lng, lat))
      const polyline = new M.Polyline({
        path: routePath,
        strokeColor: '#1A5C4C',
        strokeWeight: 4,
        strokeOpacity: 0.8,
        lineJoin: 'round',
        lineCap: 'round',
      })
      map.current.add(polyline)
      polylineRef.current = polyline
    } else if (path.length >= 2) {
      // Fallback: dashed line between points
      const polyline = new M.Polyline({
        path,
        strokeColor: '#1A5C4C',
        strokeWeight: 3,
        strokeStyle: 'dashed',
        strokeDasharray: [8, 6],
        lineJoin: 'round',
        lineCap: 'round',
      })
      map.current.add(polyline)
      polylineRef.current = polyline
    }

    map.current.setFitView(markersRef.current, false, [80, 80, 200, 80])
  }, [points, map, AMap, routes])

  useEffect(() => {
    if (ready) renderMarkers()
  }, [ready, renderMarkers])

  useEffect(() => {
    if (!map.current || !AMap.current || !ready) return
    const handler = (e: any) => {
      if (!id) return
      const name = prompt('标点名称')
      if (!name) return
      const req: CreatePointRequest = {
        day_index: 1,
        name,
        longitude: e.lnglat.getLng(),
        latitude: e.lnglat.getLat(),
      }
      pointsApi.create(id, req).then(({ data }) => {
        setPoints((prev) => [...prev, data.data])
      })
    }
    map.current.on('click', handler)
    return () => { map.current?.off('click', handler) }
  }, [ready, id])

  const handleCalculateRoute = async () => {
    if (!id || points.length < 2) return
    setCalculating(true)
    try {
      const { data } = await routesApi.calculate(id, { day_index: 1, mode: routeMode })
      setRoutes([data.data])
    } catch (err: any) {
      alert(err.response?.data?.error?.message || 'Route calculation failed')
    } finally {
      setCalculating(false)
    }
  }

  const handleSearchSelect = async (place: PlaceResult) => {
    if (!id) return
    const req: CreatePointRequest = {
      day_index: 1,
      name: place.name,
      address: place.address,
      amap_poi_id: place.poi_id,
      longitude: place.longitude,
      latitude: place.latitude,
    }
    const { data } = await pointsApi.create(id, req)
    setPoints((prev) => [...prev, data.data])
    setShowSearch(false)
  }

  const handleDeletePoint = async (pointId: string) => {
    if (!id) return
    await pointsApi.delete(id, pointId)
    setPoints((prev) => prev.filter((p) => p.id !== pointId))
  }

  const handleMoveUp = async (index: number) => {
    if (index === 0 || !id) return
    const newPoints = [...points]
    ;[newPoints[index - 1], newPoints[index]] = [newPoints[index], newPoints[index - 1]]
    setPoints(newPoints)
    await pointsApi.reorder(id, newPoints.map((p) => p.id))
  }

  const handleMoveDown = async (index: number) => {
    if (index === points.length - 1 || !id) return
    const newPoints = [...points]
    ;[newPoints[index], newPoints[index + 1]] = [newPoints[index + 1], newPoints[index]]
    setPoints(newPoints)
    await pointsApi.reorder(id, newPoints.map((p) => p.id))
  }

  if (!plan) return <div style={{ padding: 40, textAlign: 'center' }}>加载中...</div>

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', position: 'relative', background: '#f6f3ee' }}>
      {/* Top bar - capsule */}
      <div style={{
        position: 'absolute', top: 0, left: 12, right: 12, zIndex: 20,
        paddingTop: 48,
      }}>
        <div style={{
          display: 'flex', alignItems: 'center',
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
              第 1 天 · {points.length} 标点
              <button onClick={async (e) => {
                e.stopPropagation()
                if (!id || !plan) return
                const next = plan.visibility === 'public' ? 'private' : 'public'
                try {
                  const { data } = await plansApi.update(id, { visibility: next, version: plan.version })
                  setPlan(data.data)
                } catch {}
              }} style={{
                padding: '1px 6px', borderRadius: 6, border: 'none', cursor: 'pointer',
                fontSize: 9, fontWeight: 700,
                background: plan.visibility === 'public' ? 'rgba(232,111,90,0.1)' : 'rgba(26,92,76,0.1)',
                color: plan.visibility === 'public' ? 'var(--coral)' : 'var(--forest)',
              }}>
                {plan.visibility === 'public' ? '已公开' : '未公开'}
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
            <button onClick={() => setShowShare(true)} style={{
              width: 32, height: 32, borderRadius: '50%', background: 'var(--paper)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: 'none', cursor: 'pointer',
            }}>
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="var(--pencil)" strokeWidth="1.6"><path d="M16 11c0 3-2.7 5.5-6 5.5a6.6 6.6 0 01-2.3-.4L4 17.5l1.2-3A5.1 5.1 0 014 11c0-3 2.7-5.5 6-5.5s6 2.5 6 5.5z"/></svg>
            </button>
            <button onClick={async () => {
              if (!id || !plan) return
              try {
                await plansApi.update(id, { version: plan.version })
                setPlan({ ...plan, version: plan.version + 1 })
                setSaved(true)
                setTimeout(() => setSaved(false), 2000)
              } catch {}
            }} style={{
              width: 32, height: 32, borderRadius: '50%',
              background: saved ? 'var(--forest)' : 'var(--paper)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: 'none', cursor: 'pointer',
              fontSize: 14, color: saved ? '#fff' : 'var(--pencil)',
              transition: 'all 0.3s',
            }}>{saved ? '✓' : '💾'}</button>
            <button onClick={() => setShowSearch(true)} style={{
              width: 32, height: 32, borderRadius: '50%', background: 'var(--forest)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: 'none', cursor: 'pointer', color: '#fff', fontSize: 16,
            }}>+</button>
          </div>
        </div>
      </div>

      {/* Map */}
      <div ref={containerRef} style={{
        flex: expanded ? '0 0 40%' : '1',
        minHeight: 200,
        transition: 'flex 0.3s ease',
      }} />

      {/* Bottom drawer */}
      <div style={{
        background: 'var(--cream)', borderRadius: '24px 24px 0 0',
        marginTop: -16, position: 'relative', zIndex: 15,
        boxShadow: '0 -8px 30px rgba(0,0,0,0.06)',
        flex: expanded ? '1' : '0 0 auto',
        overflow: expanded ? 'auto' : 'hidden',
        transition: 'flex 0.3s ease',
      }}>
        <div style={{ width: 36, height: 4, background: '#c4bfb4', borderRadius: 2, margin: '10px auto 0' }} />

        {!expanded && (
          <div onClick={() => setExpanded(true)} style={{ padding: '14px 20px 18px', cursor: 'pointer' }}>
            {points.length === 0 ? (
              <div style={{ textAlign: 'center', color: 'var(--smoke)', padding: '8px 0' }}>
                点击右上角 + 搜索地点，或直接点击地图添加标点
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 8 }}>
                  {points.map((_, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <div style={{ width: 8, height: 8, borderRadius: '50%', background: PIN_COLORS[i % PIN_COLORS.length] }} />
                      {i < points.length - 1 && <div style={{ width: 20, height: 2, background: 'var(--border)', borderRadius: 1 }} />}
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>{points.map((p) => p.name).join(' → ')}</div>
                {routes.length > 0 && routes[0] ? (
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    padding: '8px 12px', background: 'rgba(26,92,76,0.06)',
                    borderRadius: 10, marginTop: 8,
                  }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--forest)' }}>
                      {routes[0].mode === 'walking' ? '🚶 步行' : routes[0].mode === 'driving' ? '🚗 驾车' : routes[0].mode === 'bicycling' ? '🚴 骑行' : '🚌 公交'}
                    </span>
                    <span style={{ fontSize: 12, color: 'var(--pencil)' }}>全程 <strong style={{ color: 'var(--ink)' }}>{(routes[0].distance_meters / 1000).toFixed(1)} km</strong></span>
                    <span style={{ fontSize: 12, color: 'var(--pencil)' }}>约 <strong style={{ color: 'var(--ink)' }}>{Math.round(routes[0].duration_seconds / 60)} 分钟</strong></span>
                  </div>
                ) : (
                  <div style={{ fontSize: 11, color: 'var(--smoke)', marginTop: 4 }}>{points.length} 标点 · ↑ 上滑查看行程</div>
                )}
              </>
            )}
          </div>
        )}

        {expanded && (
          <div style={{ padding: '12px 20px 80px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <span style={{ fontSize: 14, fontWeight: 700 }}>第 1 天行程</span>
              <button onClick={() => setExpanded(false)} style={{
                fontSize: 12, color: '#6b6860', background: 'none', border: 'none', cursor: 'pointer',
              }}>收起 ↓</button>
            </div>
            <div style={{
              display: 'flex', gap: 6, alignItems: 'center',
              padding: '8px 0', marginBottom: 8, borderBottom: '1px solid #e8e4dc',
            }}>
              {(['walking', 'driving', 'bicycling', 'transit'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setRouteMode(m)}
                  style={{
                    padding: '6px 12px', borderRadius: 16, border: 'none', cursor: 'pointer',
                    fontSize: 12, fontWeight: 600,
                    background: routeMode === m ? '#1A5C4C' : '#f6f3ee',
                    color: routeMode === m ? '#fff' : '#6b6860',
                  }}
                >
                  {m === 'walking' ? '步行' : m === 'driving' ? '驾车' : m === 'bicycling' ? '骑行' : '公交'}
                </button>
              ))}
              <button
                onClick={handleCalculateRoute}
                disabled={calculating || points.length < 2}
                style={{
                  marginLeft: 'auto', padding: '6px 14px', borderRadius: 16,
                  border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600,
                  background: '#E86F5A', color: '#fff',
                  opacity: calculating || points.length < 2 ? 0.5 : 1,
                }}
              >
                {calculating ? '计算中...' : '计算路线'}
              </button>
            </div>

            {routes.length > 0 && routes[0] && (
              <div style={{
                padding: '10px 14px', background: 'rgba(26,92,76,0.06)',
                borderRadius: 12, marginBottom: 12, display: 'flex', gap: 16, alignItems: 'center',
              }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: '#1A5C4C' }}>
                  {routes[0].mode === 'walking' ? '🚶 步行' : routes[0].mode === 'driving' ? '🚗 驾车' : routes[0].mode === 'bicycling' ? '🚴 骑行' : '🚌 公交'}
                </span>
                <span style={{ fontSize: 13, color: '#6b6860' }}>
                  全程 <strong style={{ color: '#2b2d2e' }}>{(routes[0].distance_meters / 1000).toFixed(1)} km</strong>
                </span>
                <span style={{ fontSize: 13, color: '#6b6860' }}>
                  约 <strong style={{ color: '#2b2d2e' }}>{Math.round(routes[0].duration_seconds / 60)} 分钟</strong>
                </span>
              </div>
            )}
            {points.length === 0 && (
              <div style={{ textAlign: 'center', color: '#c4bfb4', padding: 40 }}>还没有标点</div>
            )}
            {points.map((pt, i) => (
              <div key={pt.id}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 0' }}>
                  <div style={{
                    width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                    background: PIN_COLORS[i % PIN_COLORS.length],
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: '#fff', fontSize: 11, fontWeight: 700, marginTop: 2,
                  }}>{i + 1}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{pt.name}</div>
                    <div style={{ fontSize: 11, color: '#6b6860', display: 'flex', gap: 8 }}>
                      {pt.address && <span>{pt.address}</span>}
                      {pt.stay_minutes && <span>停留 {pt.stay_minutes} 分钟</span>}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button onClick={() => handleMoveUp(i)} disabled={i === 0}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, color: i === 0 ? '#e8e4dc' : '#6b6860' }}>↑</button>
                    <button onClick={() => handleMoveDown(i)} disabled={i === points.length - 1}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, color: i === points.length - 1 ? '#e8e4dc' : '#6b6860' }}>↓</button>
                    <button onClick={() => handleDeletePoint(pt.id)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, color: '#E86F5A' }}>×</button>
                  </div>
                </div>
                {i < points.length - 1 && (
                  <div style={{ padding: '2px 0 2px 13px', fontSize: 11, color: '#c4bfb4' }}>┊</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {showSearch && <SearchPanel onSelect={handleSearchSelect} onClose={() => setShowSearch(false)} />}
      {showShare && id && <SharePanel planId={id} onClose={() => setShowShare(false)} />}
    </div>
  )
}
