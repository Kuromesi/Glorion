import { useState } from 'react'
import type { PlanPoint } from '../api/points'
import type { PlanRoute } from '../api/routes'
import { PIN_COLORS, MODE_OPTIONS, type RouteMode, type MapConnection, getModeLabelWithIcon, getPointTypeLabel } from '../utils/constants'
import { formatDistance } from '../utils/geo-utils'

interface Props {
  points: PlanPoint[]
  routes: PlanRoute[]
  routeMode: RouteMode
  connections: MapConnection[]
  pointTypes: Record<string, string>
  calculating: boolean
  onSetRouteMode: (mode: RouteMode) => void
  onCalculateRoute: () => void
  onDeletePoint: (pointId: string) => void
  onMoveUp: (index: number) => void
  onMoveDown: (index: number) => void
}

export default function PlanDrawer({
  points, routes, routeMode, connections, pointTypes, calculating,
  onSetRouteMode, onCalculateRoute, onDeletePoint, onMoveUp, onMoveDown,
}: Props) {
  const [expanded, setExpanded] = useState(false)

  return (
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
              点击地图添加标点，或搜索地点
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
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>{points.map(p => p.name).join(' → ')}</div>
              {routes.length > 0 && routes[0] ? (
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  padding: '8px 12px', background: 'rgba(26,92,76,0.06)',
                  borderRadius: 10, marginTop: 8,
                }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--forest)' }}>{getModeLabelWithIcon(routes[0].mode)}</span>
                  <span style={{ fontSize: 12, color: 'var(--pencil)' }}>全程 <strong style={{ color: 'var(--ink)' }}>{formatDistance(routes[0].distance_meters)}</strong></span>
                  <span style={{ fontSize: 12, color: 'var(--pencil)' }}>约 <strong style={{ color: 'var(--ink)' }}>{Math.round(routes[0].duration_seconds / 60)} 分钟</strong></span>
                </div>
              ) : (
                <div style={{ fontSize: 11, color: 'var(--smoke)', marginTop: 4 }}>
                  {points.length} 标点{connections.length > 0 ? ` · ${connections.length} 连线` : ''} · ↑ 上滑查看行程
                </div>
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
            {MODE_OPTIONS.map(m => (
              <button
                key={m.key}
                onClick={() => onSetRouteMode(m.key)}
                style={{
                  padding: '6px 12px', borderRadius: 16, border: 'none', cursor: 'pointer',
                  fontSize: 12, fontWeight: 600,
                  background: routeMode === m.key ? 'var(--forest)' : 'var(--cream)',
                  color: routeMode === m.key ? '#fff' : 'var(--pencil)',
                }}
              >
                {m.label}
              </button>
            ))}
            <button
              onClick={onCalculateRoute}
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
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--forest)' }}>{getModeLabelWithIcon(routes[0].mode)}</span>
              <span style={{ fontSize: 13, color: 'var(--pencil)' }}>全程 <strong style={{ color: 'var(--ink)' }}>{formatDistance(routes[0].distance_meters)}</strong></span>
              <span style={{ fontSize: 13, color: 'var(--pencil)' }}>约 <strong style={{ color: 'var(--ink)' }}>{Math.round(routes[0].duration_seconds / 60)} 分钟</strong></span>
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
                    {pointTypes[pt.id] && (
                      <span style={{
                        background: 'rgba(26,92,76,0.06)', padding: '1px 6px',
                        borderRadius: 6, fontSize: 10, color: 'var(--forest)',
                      }}>{getPointTypeLabel(pointTypes[pt.id])}</span>
                    )}
                    {pt.address && <span>{pt.address}</span>}
                    {pt.stay_minutes && <span>停留 {pt.stay_minutes} 分钟</span>}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button onClick={() => onMoveUp(i)} disabled={i === 0}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, color: i === 0 ? '#e8e4dc' : '#6b6860' }}>↑</button>
                  <button onClick={() => onMoveDown(i)} disabled={i === points.length - 1}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, color: i === points.length - 1 ? '#e8e4dc' : '#6b6860' }}>↓</button>
                  <button onClick={() => onDeletePoint(pt.id)}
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
  )
}
