import { useEffect, useRef, useCallback } from 'react'
import type { MutableRefObject } from 'react'
import type { PlanPoint } from '../api/points'
import { weatherApi, type WeatherData } from '../api/weather'
import { groupPointsByCity, type CityGroup } from '../utils/group-points'

interface UseWeatherOverlaysOptions {
  map: MutableRefObject<any>
  AMap: MutableRefObject<any>
  ready: boolean
  points: PlanPoint[]
  /** point.city 缺失时的兜底分组键，通常是 plan.destination_city */
  fallbackCity: string
  onBadgeClick: (pointId: string, data: WeatherData, cx: number, cy: number) => void
  onError?: (message: string) => void
}

// 分档自适应阈值（沿用 weather-strategy-viz.html 方案 02）
const FULL_ZOOM = 12 // zoom >= 12：完整气泡（图标 + 温度）
const MINI_ZOOM = 9 //  9 <= zoom < 12：仅小图标；zoom < 9：城市聚合
const DEBOUNCE_MS = 600

type Tier = 'full' | 'mini' | 'cluster'
function tierFor(zoom: number): Tier {
  if (zoom >= FULL_ZOOM) return 'full'
  if (zoom >= MINI_ZOOM) return 'mini'
  return 'cluster'
}

const weatherCache = new Map<string, { data: WeatherData; ts: number }>()
const CACHE_TTL = 30 * 60 * 1000

function cacheKey(lat: number, lng: number) {
  return `${Math.round(lat * 100)},${Math.round(lng * 100)}`
}

// 天气图标内层 SVG（不含 <svg> 外壳），供完整/小图标/聚合三档复用
function iconSvg(icon: string): string {
  const code = icon.replace(/[dn]$/, '')
  const a = '#F0C27F', s = '#C4BFB4', sk = '#5BA4B5', dk = '#9BAFB8'
  switch (code) {
    case '01':
      return `<circle cx="12" cy="12" r="4.5" fill="${a}"/><g stroke="${a}" stroke-width="1.8" stroke-linecap="round"><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/></g>`
    case '02':
      return `<circle cx="10" cy="9" r="3.5" fill="${a}"/><path d="M8 16a3 3 0 0 1 2.5-3 2 2 0 0 1 4 1A2.2 2.2 0 0 1 15 18.5H8.3A2.8 2.8 0 0 1 8 16z" fill="${s}" opacity="0.5"/>`
    case '03': case '04':
      return `<path d="M7 14.5a4.5 4.5 0 0 1 4-4.5 3.5 3.5 0 0 1 6.2 1.5A3.5 3.5 0 0 1 18 18H7.5A4 4 0 0 1 7 14.5z" fill="${s}"/>`
    case '09': case '10':
      return `<path d="M7 13a4 4 0 0 1 3.5-4 3 3 0 0 1 5.5 1.5A3 3 0 0 1 17 16H7.5A3.5 3.5 0 0 1 7 13z" fill="${dk}"/><line x1="9" y1="18" x2="8.2" y2="21" stroke="${sk}" stroke-width="1.5" stroke-linecap="round"/><line x1="12" y1="18" x2="11.2" y2="21" stroke="${sk}" stroke-width="1.5" stroke-linecap="round"/>`
    case '11':
      return `<path d="M7 11a4 4 0 0 1 3.5-4 3 3 0 0 1 5.5 1.5A3 3 0 0 1 17 14H7.5A3.5 3.5 0 0 1 7 11z" fill="${dk}"/><polyline points="12,15 10,19 13,19 11,23" stroke="${a}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`
    default:
      return `<circle cx="10" cy="9" r="3.5" fill="${a}"/><path d="M8 16a3 3 0 0 1 2.5-3 2 2 0 0 1 4 1A2.2 2.2 0 0 1 15 18.5H8.3A2.8 2.8 0 0 1 8 16z" fill="${s}" opacity="0.5"/>`
  }
}

// 完整气泡：图标 + 温度
function fullBadgeHtml(icon: string, temp: number): string {
  return `<div style="
    display:flex;align-items:center;gap:4px;
    background:rgba(255,252,245,0.92);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);
    border-radius:10px;padding:4px 8px 4px 6px;
    box-shadow:0 1px 6px rgba(0,0,0,0.1),0 0 0 0.5px rgba(0,0,0,0.04);
    cursor:pointer;white-space:nowrap;user-select:none;
  "><svg width="15" height="15" viewBox="0 0 24 24" fill="none">${iconSvg(icon)}</svg><span style="font-size:11px;font-weight:700;color:#2B2D2E;line-height:1">${Math.round(temp)}°</span></div>`
}

// 小图标：仅图标，圆形，省空间
function miniBadgeHtml(icon: string): string {
  return `<div style="
    display:flex;align-items:center;justify-content:center;
    background:rgba(255,252,245,0.92);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);
    border-radius:50%;padding:3px;
    box-shadow:0 1px 5px rgba(0,0,0,0.12),0 0 0 0.5px rgba(0,0,0,0.04);
    cursor:pointer;user-select:none;
  "><svg width="16" height="16" viewBox="0 0 24 24" fill="none">${iconSvg(icon)}</svg></div>`
}

// 城市聚合泡：数字(该组点数) + 城市名 + 代表天气
function clusterHtml(group: CityGroup, weather?: WeatherData): string {
  const wx = weather
    ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" style="vertical-align:-2px">${iconSvg(weather.current.icon)}</svg> ${Math.round(weather.current.temp)}°`
    : '…'
  return `<div style="
    display:flex;align-items:center;gap:6px;
    background:rgba(255,252,245,0.95);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
    border-radius:20px;padding:5px 12px 5px 6px;
    box-shadow:0 3px 12px rgba(0,0,0,0.18),0 0 0 0.5px rgba(0,0,0,0.05);
    cursor:pointer;white-space:nowrap;user-select:none;
  ">
    <div style="width:24px;height:24px;border-radius:50%;background:#1A5C4C;color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0">${group.points.length}</div>
    <div style="display:flex;flex-direction:column;line-height:1.2">
      <span style="font-size:11px;font-weight:700;color:#2B2D2E">${group.city}</span>
      <span style="font-size:10px;font-weight:600;color:#6B6860">${wx}</span>
    </div>
  </div>`
}

export function useWeatherOverlays({ map, AMap, ready, points, fallbackCity, onBadgeClick, onError }: UseWeatherOverlaysOptions) {
  const badgesRef = useRef<any[]>([])
  const clustersRef = useRef<any[]>([])
  const tierRef = useRef<Tier | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pendingRef = useRef(new Set<string>())
  const dataRef = useRef(new Map<string, WeatherData>())
  const onBadgeClickRef = useRef(onBadgeClick)
  onBadgeClickRef.current = onBadgeClick
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

  const clearBadges = useCallback(() => {
    const m = map.current
    if (m) badgesRef.current.forEach(b => m.remove(b))
    badgesRef.current = []
  }, [map])

  const clearClusters = useCallback(() => {
    const m = map.current
    if (m) clustersRef.current.forEach(c => m.remove(c))
    clustersRef.current = []
  }, [map])

  // 取天气（走缓存 + 去重），拿到后回调
  const fetchWeather = useCallback((pt: PlanPoint, onData: (w: WeatherData) => void) => {
    const key = cacheKey(pt.latitude, pt.longitude)
    const cached = weatherCache.get(key)
    if (cached && Date.now() - cached.ts < CACHE_TTL) {
      dataRef.current.set(pt.id, cached.data)
      onData(cached.data)
      return
    }
    if (pendingRef.current.has(pt.id)) return
    pendingRef.current.add(pt.id)
    weatherApi.getWeather(pt.latitude, pt.longitude)
      .then(({ data: resp }) => {
        const weather = resp.data
        weatherCache.set(key, { data: weather, ts: Date.now() })
        dataRef.current.set(pt.id, weather)
        onData(weather)
      })
      .catch(() => {
        onErrorRef.current?.('天气信息加载失败')
      })
      .finally(() => { pendingRef.current.delete(pt.id) })
  }, [])

  const createBadge = useCallback((pt: PlanPoint, weather: WeatherData, tier: Tier) => {
    const m = map.current
    const M = AMap.current
    if (!m || !M) return
    if (badgesRef.current.find(b => b._ptId === pt.id)) return

    const marker = new M.Marker({
      position: [Number(pt.longitude), Number(pt.latitude)],
      content: tier === 'mini' ? miniBadgeHtml(weather.current.icon) : fullBadgeHtml(weather.current.icon, weather.current.temp),
      offset: tier === 'mini' ? new M.Pixel(12, -30) : new M.Pixel(15, -35),
      anchor: 'bottom-left',
      zIndex: 110,
    })
    marker._ptId = pt.id
    marker.on('click', () => {
      const pos = m.lngLatToContainer(marker.getPosition())
      onBadgeClickRef.current(pt.id, weather, pos.x, pos.y)
    })
    m.add(marker)
    badgesRef.current.push(marker)
  }, [map, AMap])

  const zoomIntoGroup = useCallback((group: CityGroup) => {
    const m = map.current
    const M = AMap.current
    if (!m || !M) return
    if (group.points.length === 1) {
      m.setZoomAndCenter(FULL_ZOOM + 2, [group.centroid.lng, group.centroid.lat])
      return
    }
    const lngs = group.points.map(p => Number(p.longitude))
    const lats = group.points.map(p => Number(p.latitude))
    try {
      const sw = new M.LngLat(Math.min(...lngs), Math.min(...lats))
      const ne = new M.LngLat(Math.max(...lngs), Math.max(...lats))
      m.setBounds(new M.Bounds(sw, ne), false, [80, 80, 80, 80])
    } catch {
      m.setZoomAndCenter(FULL_ZOOM, [group.centroid.lng, group.centroid.lat])
    }
  }, [map, AMap])

  const createCluster = useCallback((group: CityGroup) => {
    const m = map.current
    const M = AMap.current
    if (!m || !M) return

    const marker = new M.Marker({
      position: [group.centroid.lng, group.centroid.lat],
      content: clusterHtml(group),
      offset: new M.Pixel(0, 0),
      anchor: 'center',
      zIndex: 120,
    })
    marker._city = group.city
    marker.on('click', () => zoomIntoGroup(group))
    m.add(marker)
    clustersRef.current.push(marker)

    // 代表点天气到位后填充
    fetchWeather(group.representative, (weather) => {
      if (clustersRef.current.includes(marker)) marker.setContent(clusterHtml(group, weather))
    })
  }, [map, AMap, fetchWeather, zoomIntoGroup])

  const update = useCallback(() => {
    const m = map.current
    const M = AMap.current
    if (!m || !M) return

    const tier = tierFor(m.getZoom())
    // 档位切换：清掉另一档的图层，避免残留
    if (tierRef.current !== tier) {
      clearBadges()
      clearClusters()
      tierRef.current = tier
    }

    const bounds = m.getBounds()
    const visiblePoints = points.filter(pt =>
      bounds.contains(new M.LngLat(Number(pt.longitude), Number(pt.latitude))),
    )

    if (tier === 'cluster') {
      clearBadges()
      clearClusters()
      const groups = groupPointsByCity(visiblePoints, fallbackCity)
      groups.forEach(createCluster)
      return
    }

    // full / mini：按视口裁剪单点 badge
    clearClusters()
    const visibleIds = new Set(visiblePoints.map(p => p.id))
    badgesRef.current
      .filter(b => !visibleIds.has(b._ptId))
      .forEach(b => m.remove(b))
    badgesRef.current = badgesRef.current.filter(b => visibleIds.has(b._ptId))

    for (const pt of visiblePoints) {
      fetchWeather(pt, (weather) => createBadge(pt, weather, tier))
    }
  }, [points, fallbackCity, map, AMap, clearBadges, clearClusters, createBadge, createCluster, fetchWeather])

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return

    const handler = () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(update, DEBOUNCE_MS)
    }

    handler() // 初次

    m.on('moveend', handler)
    m.on('zoomend', handler)
    return () => {
      m.off('moveend', handler)
      m.off('zoomend', handler)
      if (timerRef.current) clearTimeout(timerRef.current)
      clearBadges()
      clearClusters()
    }
  }, [map, ready, update, clearBadges, clearClusters])

  // points / fallbackCity 变化时重渲染
  useEffect(() => {
    if (ready) update()
  }, [points, fallbackCity, ready, update])
}
