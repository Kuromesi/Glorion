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
  const [showAI, setShowAI] = useState(false)
  const [aiMessages, setAiMessages] = useState<Array<{role: 'ai' | 'user'; text: string}>>([])
  const [aiInput, setAiInput] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [routes, setRoutes] = useState<PlanRoute[]>([])
  const [routeMode, setRouteMode] = useState<'walking' | 'driving' | 'transit' | 'bicycling'>('walking')
  const [saving, setSaving] = useState(false)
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
        setSaving(true)
        setTimeout(() => setSaving(false), 500)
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
    setSaving(true)
    const { data } = await pointsApi.create(id, req)
    setPoints((prev) => [...prev, data.data])
    setShowSearch(false)
    setTimeout(() => setSaving(false), 500)
  }

  const handleDeletePoint = async (pointId: string) => {
    if (!id) return
    setSaving(true)
    await pointsApi.delete(id, pointId)
    setPoints((prev) => prev.filter((p) => p.id !== pointId))
    setTimeout(() => setSaving(false), 500)
  }

  const handleMoveUp = async (index: number) => {
    if (index === 0 || !id) return
    const newPoints = [...points]
    ;[newPoints[index - 1], newPoints[index]] = [newPoints[index], newPoints[index - 1]]
    setPoints(newPoints)
    setSaving(true)
    await pointsApi.reorder(id, newPoints.map((p) => p.id))
    setTimeout(() => setSaving(false), 500)
  }

  const handleMoveDown = async (index: number) => {
    if (index === points.length - 1 || !id) return
    const newPoints = [...points]
    ;[newPoints[index], newPoints[index + 1]] = [newPoints[index + 1], newPoints[index]]
    setPoints(newPoints)
    setSaving(true)
    await pointsApi.reorder(id, newPoints.map((p) => p.id))
    setTimeout(() => setSaving(false), 500)
  }

  const handleAISend = () => {
    if (!aiInput.trim()) return
    const userMsg = aiInput.trim()
    setAiMessages(prev => [...prev, { role: 'user', text: userMsg }])
    setAiInput('')
    setAiLoading(true)
    setTimeout(() => {
      const reply = points.length === 0
        ? '还没有添加任何地点。点击右上角「添加地点」搜索目的地，或者告诉我你想去哪里，我来帮你推荐！'
        : `看到你规划了「${plan?.title}」，目前有 ${points.length} 个地点：${points.map(p => p.name).join('、')}。有什么想调整的吗？`
      setAiMessages(prev => [...prev, { role: 'ai', text: reply }])
      setAiLoading(false)
    }, 800)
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
              <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: saving ? '#f4a825' : '#4caf50', flexShrink: 0 }} />
              {saving ? '保存中…' : '已保存'} · 第 1 天 · {points.length} 标点 ·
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
                setTimeout(() => setSaving(false), 500)
              }
            }} style={{
              width: 28, height: 28, borderRadius: '50%',
              background: plan.visibility === 'public' ? 'rgba(232,111,90,0.1)' : 'rgba(136,136,136,0.1)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: 'none', cursor: 'pointer',
            }}>
              {plan.visibility === 'public' ? (
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="var(--coral)" strokeWidth="1.6">
                  <circle cx="10" cy="10" r="8"/>
                  <path d="M2 10h16M10 2c2.5 2.5 3.5 5 3.5 8s-1 5.5-3.5 8c-2.5-2.5-3.5-5-3.5-8s1-5.5 3.5-8z"/>
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="#888" strokeWidth="1.6">
                  <rect x="4" y="9" width="12" height="9" rx="1"/>
                  <path d="M7 9V6a3 3 0 016 0v3"/>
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
        flex: expanded ? '0 0 40%' : showAI ? '0 0 40%' : '1',
        minHeight: 200,
        transition: 'flex 0.3s ease',
        position: 'relative',
      }}>
        {/* AI floating bubble */}
        {!showAI && (
          <button onClick={() => {
            setShowAI(true)
            setExpanded(false)
            if (aiMessages.length === 0) {
              setAiMessages([{ role: 'ai', text: '你好！我是你的 AI 旅行助手。有什么可以帮你的吗？' }])
            }
          }} style={{
            position: 'absolute', bottom: 80, right: 14, zIndex: 8,
            width: 44, height: 44, borderRadius: '50%',
            background: 'var(--forest)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: 'none', cursor: 'pointer',
            boxShadow: '0 6px 20px rgba(26,92,76,0.35)',
          }}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth="1.8">
              <path d="M4 4h12v10H8l-4 3V4z"/>
              <path d="M7 8h6M7 11h4"/>
            </svg>
          </button>
        )}
      </div>

      {/* Bottom drawer */}
      {!showAI && (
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
      )}

      {/* AI chat panel */}
      {showAI && (
        <div style={{
          flex: 1, background: 'var(--cream)',
          borderRadius: '18px 18px 0 0', marginTop: -16,
          position: 'relative', zIndex: 15,
          boxShadow: '0 -8px 30px rgba(0,0,0,0.06)',
          display: 'flex', flexDirection: 'column',
          overflow: 'hidden',
        }}>
          <div style={{ width: 36, height: 4, background: '#c4bfb4', borderRadius: 2, margin: '10px auto 0' }} />

          {/* Header */}
          <div style={{ padding: '10px 16px 8px', display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid #e8e4dc' }}>
            <div style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--forest)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth="2"><path d="M4 4h12v10H8l-4 3V4z"/></svg>
            </div>
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--forest)' }}>AI 旅行助手</div>
              <div style={{ fontSize: 9, color: 'var(--pencil)' }}>基于当前规划上下文</div>
            </div>
            <button onClick={() => setShowAI(false)} style={{
              marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer',
              fontSize: 13, color: 'var(--pencil)', padding: '2px 6px',
            }}>收起 ↓</button>
          </div>

          {/* Messages */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px' }}>
            {aiMessages.map((msg, i) => (
              <div key={i} style={{
                marginBottom: 8,
                display: 'flex',
                justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
              }}>
                <div style={{
                  maxWidth: '82%',
                  padding: '8px 12px',
                  fontSize: 12, lineHeight: 1.6,
                  borderRadius: msg.role === 'user'
                    ? '12px 12px 2px 12px'
                    : '12px 12px 12px 2px',
                  background: msg.role === 'user' ? '#fff' : 'rgba(26,92,76,0.07)',
                  border: msg.role === 'user' ? '1px solid #e8e4dc' : 'none',
                  color: msg.role === 'user' ? 'var(--ink)' : 'var(--forest)',
                }}>
                  {msg.text}
                </div>
              </div>
            ))}
            {aiLoading && (
              <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                <div style={{
                  padding: '8px 12px', borderRadius: '12px 12px 12px 2px',
                  background: 'rgba(26,92,76,0.07)', fontSize: 12, color: 'var(--forest)',
                }}>
                  <span style={{ display: 'inline-flex', gap: 3 }}>
                    <span style={{ animation: 'pulse 1s infinite' }}>·</span>
                    <span style={{ animation: 'pulse 1s infinite 0.2s' }}>·</span>
                    <span style={{ animation: 'pulse 1s infinite 0.4s' }}>·</span>
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Input */}
          <div style={{ padding: '8px 12px 12px', borderTop: '1px solid #e8e4dc', display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              value={aiInput}
              onChange={e => setAiInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAISend()}
              placeholder="问 AI 任何问题…"
              style={{
                flex: 1, background: '#fff', border: '1px solid #e8e4dc',
                borderRadius: 16, padding: '8px 14px', fontSize: 12,
                outline: 'none', color: 'var(--ink)',
              }}
            />
            <button onClick={handleAISend} disabled={aiLoading || !aiInput.trim()} style={{
              width: 32, height: 32, borderRadius: '50%',
              background: aiInput.trim() && !aiLoading ? 'var(--forest)' : '#e8e4dc',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: 'none', cursor: aiInput.trim() && !aiLoading ? 'pointer' : 'default',
              flexShrink: 0, transition: 'background 0.2s',
            }}>
              <div style={{ width: 0, height: 0, borderLeft: '7px solid #fff', borderTop: '5px solid transparent', borderBottom: '5px solid transparent', marginLeft: 2 }} />
            </button>
          </div>
        </div>
      )}

      {showSearch && <SearchPanel onSelect={handleSearchSelect} onClose={() => setShowSearch(false)} />}
      {showShare && id && <SharePanel planId={id} onClose={() => setShowShare(false)} />}
    </div>
  )
}
