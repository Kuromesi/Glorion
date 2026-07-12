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
  /** Fallback grouping key when point.city is missing, usually the plan's primary city. */
  fallbackCity: string
  onBadgeClick: (pointId: string, data: WeatherData, cx: number, cy: number) => void
  /** Called at zoom >= 12 to show the city weather card instead of per-point bubbles; null leaves the city tier. */
  onCityCard?: (data: { city: string; weather: WeatherData } | null) => void
  onError?: (message: string) => void
}

// Three display-tier thresholds.
const CITY_ZOOM = 12 // zoom >= 12: city weather card, avoiding duplicate same-city bubbles.
const CLUSTER_ZOOM = 9 // zoom < 9: large cluster bubbles; zoom 9-11: compact clusters plus per-point badges.
const CLUSTER_PX = 80 // Points closer than this screen-pixel distance are merged into a cluster.
const DEBOUNCE_MS = 600

type Tier = 'city' | 'full' | 'cluster'
function tierFor(zoom: number): Tier {
  if (zoom >= CITY_ZOOM) return 'city'
  if (zoom >= CLUSTER_ZOOM) return 'full'
  return 'cluster'
}

const weatherCache = new Map<string, { data: WeatherData; ts: number }>()
const CACHE_TTL = 30 * 60 * 1000

function cacheKey(lat: number, lng: number) {
  return `${Math.round(lat * 100)},${Math.round(lng * 100)}`
}

// Clusters points by screen-pixel distance.
interface ScreenCluster {
  points: PlanPoint[]
  centroid: { x: number; y: number }
}

function screenCluster(points: PlanPoint[], m: any, threshold: number): ScreenCluster[] {
  const screenPts = points
    .map(p => {
      try {
        const px = m.lngLatToContainer([Number(p.longitude), Number(p.latitude)])
        return { point: p, x: px.x, y: px.y }
      } catch {
        return null
      }
    })
    .filter(Boolean) as Array<{ point: PlanPoint; x: number; y: number }>

  const clusters: ScreenCluster[] = []
  for (const sp of screenPts) {
    let merged = false
    for (const c of clusters) {
      const dx = c.centroid.x - sp.x
      const dy = c.centroid.y - sp.y
      if (Math.sqrt(dx * dx + dy * dy) < threshold) {
        const n = c.points.length
        c.centroid = { x: (c.centroid.x * n + sp.x) / (n + 1), y: (c.centroid.y * n + sp.y) / (n + 1) }
        c.points.push(sp.point)
        merged = true
        break
      }
    }
    if (!merged) clusters.push({ points: [sp.point], centroid: { x: sp.x, y: sp.y } })
  }
  return clusters
}

// Inner weather icon SVG without the outer <svg>, reused by badges and cluster bubbles.
function iconSvg(icon: string): string {
  const code = icon.replace(/[dn]$/, '')
  const a = '#F0C27F',
    s = '#C4BFB4',
    sk = '#5BA4B5',
    dk = '#9BAFB8'
  switch (code) {
    case '01':
      return `<circle cx="12" cy="12" r="4.5" fill="${a}"/><g stroke="${a}" stroke-width="1.8" stroke-linecap="round"><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/></g>`
    case '02':
      return `<circle cx="10" cy="9" r="3.5" fill="${a}"/><path d="M8 16a3 3 0 0 1 2.5-3 2 2 0 0 1 4 1A2.2 2.2 0 0 1 15 18.5H8.3A2.8 2.8 0 0 1 8 16z" fill="${s}" opacity="0.5"/>`
    case '03':
    case '04':
      return `<path d="M7 14.5a4.5 4.5 0 0 1 4-4.5 3.5 3.5 0 0 1 6.2 1.5A3.5 3.5 0 0 1 18 18H7.5A4 4 0 0 1 7 14.5z" fill="${s}"/>`
    case '09':
    case '10':
      return `<path d="M7 13a4 4 0 0 1 3.5-4 3 3 0 0 1 5.5 1.5A3 3 0 0 1 17 16H7.5A3.5 3.5 0 0 1 7 13z" fill="${dk}"/><line x1="9" y1="18" x2="8.2" y2="21" stroke="${sk}" stroke-width="1.5" stroke-linecap="round"/><line x1="12" y1="18" x2="11.2" y2="21" stroke="${sk}" stroke-width="1.5" stroke-linecap="round"/>`
    case '11':
      return `<path d="M7 11a4 4 0 0 1 3.5-4 3 3 0 0 1 5.5 1.5A3 3 0 0 1 17 14H7.5A3.5 3.5 0 0 1 7 11z" fill="${dk}"/><polyline points="12,15 10,19 13,19 11,23" stroke="${a}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`
    default:
      return `<circle cx="10" cy="9" r="3.5" fill="${a}"/><path d="M8 16a3 3 0 0 1 2.5-3 2 2 0 0 1 4 1A2.2 2.2 0 0 1 15 18.5H8.3A2.8 2.8 0 0 1 8 16z" fill="${s}" opacity="0.5"/>`
  }
}

// Full badge: icon plus temperature.
function fullBadgeHtml(icon: string, temp: number): string {
  return `<div style="
    display:flex;align-items:center;gap:4px;
    background:rgba(255,252,245,0.92);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);
    border-radius:10px;padding:4px 8px 4px 6px;
    box-shadow:0 1px 6px rgba(0,0,0,0.1),0 0 0 0.5px rgba(0,0,0,0.04);
    cursor:pointer;white-space:nowrap;user-select:none;
  "><svg width="15" height="15" viewBox="0 0 24 24" fill="none">${iconSvg(icon)}</svg><span style="font-size:11px;font-weight:700;color:#2B2D2E;line-height:1">${Math.round(temp)}°</span></div>`
}

// Near-range cluster bubble for zoom 9-13: count plus temperature in a compact size.
function fullClusterHtml(count: number, weather?: WeatherData): string {
  const wx = weather
    ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" style="vertical-align:-2px">${iconSvg(weather.current.icon)}</svg> ${Math.round(weather.current.temp)}°`
    : '…'
  return `<div style="
    display:flex;align-items:center;gap:5px;
    background:rgba(255,252,245,0.92);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
    border-radius:20px;padding:3px 10px 3px 4px;
    box-shadow:0 2px 8px rgba(0,0,0,0.12),0 0 0 0.5px rgba(0,0,0,0.04);
    cursor:pointer;white-space:nowrap;user-select:none;
  ">
    <div style="width:20px;height:20px;border-radius:50%;background:var(--primary);color:#fff;font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0">${count}</div>
    <span style="font-size:10px;font-weight:600;color:#6B6860">${wx}</span>
  </div>`
}

// Far-range cluster bubble for zoom < 9: larger count plus temperature.
function clusterHtml(count: number, weather?: WeatherData): string {
  const wx = weather
    ? `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="vertical-align:-2px">${iconSvg(weather.current.icon)}</svg> ${Math.round(weather.current.temp)}°`
    : '…'
  return `<div style="
    display:flex;align-items:center;gap:6px;
    background:rgba(255,252,245,0.95);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
    border-radius:20px;padding:5px 12px 5px 6px;
    box-shadow:0 3px 12px rgba(0,0,0,0.18),0 0 0 0.5px rgba(0,0,0,0.05);
    cursor:pointer;white-space:nowrap;user-select:none;
  ">
    <div style="width:24px;height:24px;border-radius:50%;background:var(--primary);color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0">${count}</div>
    <span style="font-size:11px;font-weight:700;color:#2B2D2E">${wx}</span>
  </div>`
}

export function useWeatherOverlays({
  map,
  AMap,
  ready,
  points,
  fallbackCity,
  onBadgeClick,
  onCityCard,
  onError,
}: UseWeatherOverlaysOptions) {
  const badgesRef = useRef<any[]>([])
  const clustersRef = useRef<any[]>([])
  const clusterPtIdsRef = useRef(new Set<string>())
  const tierRef = useRef<Tier | null>(null)
  const cityGroupRef = useRef<CityGroup | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pendingRef = useRef(new Set<string>())
  const dataRef = useRef(new Map<string, WeatherData>())
  const onBadgeClickRef = useRef(onBadgeClick)
  onBadgeClickRef.current = onBadgeClick
  const onCityCardRef = useRef(onCityCard)
  onCityCardRef.current = onCityCard
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

  const clearBadges = useCallback(() => {
    const m = map.current
    if (m) badgesRef.current.forEach(b => m.remove(b))
    badgesRef.current = []
    clusterPtIdsRef.current.clear()
  }, [map])

  const clearClusters = useCallback(() => {
    const m = map.current
    if (m) clustersRef.current.forEach(c => m.remove(c))
    clustersRef.current = []
  }, [map])

  // Fetch weather with cache and in-flight deduplication, then invoke the callback.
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
    weatherApi
      .getWeather(pt.latitude, pt.longitude)
      .then(({ data: resp }) => {
        const weather = resp.data
        weatherCache.set(key, { data: weather, ts: Date.now() })
        dataRef.current.set(pt.id, weather)
        onData(weather)
      })
      .catch(() => {
        onErrorRef.current?.('天气信息加载失败')
      })
      .finally(() => {
        pendingRef.current.delete(pt.id)
      })
  }, [])

  // Per-point badge, created only when the point is not part of a cluster.
  const createBadge = useCallback(
    (pt: PlanPoint, weather: WeatherData) => {
      const m = map.current
      const M = AMap.current
      if (!m || !M) return
      if (badgesRef.current.find(b => b._ptId === pt.id)) return
      if (clusterPtIdsRef.current.has(pt.id)) return

      const marker = new M.Marker({
        position: [Number(pt.longitude), Number(pt.latitude)],
        content: fullBadgeHtml(weather.current.icon, weather.current.temp),
        // Tuck the badge into the pin's top-right corner. The pin is a 38px circle centered on
        // the point (radius 19), so -26 leaves only a ~7px gap above it instead of floating away.
        offset: new M.Pixel(10, -26),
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
    },
    [map, AMap],
  )

  // Zoom to fit all points in a cluster after clicking it.
  const zoomIntoCluster = useCallback(
    (cluster: ScreenCluster) => {
      const m = map.current
      const M = AMap.current
      if (!m || !M) return
      if (cluster.points.length === 1) {
        m.setZoomAndCenter(CITY_ZOOM, [Number(cluster.points[0].longitude), Number(cluster.points[0].latitude)])
        return
      }
      const lngs = cluster.points.map(p => Number(p.longitude))
      const lats = cluster.points.map(p => Number(p.latitude))
      try {
        const sw = new M.LngLat(Math.min(...lngs), Math.min(...lats))
        const ne = new M.LngLat(Math.max(...lngs), Math.max(...lats))
        m.setBounds(new M.Bounds(sw, ne), false, [80, 80, 80, 80])
      } catch {
        m.setZoomAndCenter(m.getZoom() + 2, [Number(cluster.points[0].longitude), Number(cluster.points[0].latitude)])
      }
    },
    [map, AMap],
  )

  // Create the cluster marker at the representative point position.
  const createClusterMarker = useCallback(
    (cluster: ScreenCluster, variant: 'full' | 'cluster') => {
      const m = map.current
      const M = AMap.current
      if (!m || !M) return

      const rep = cluster.points[0]
      const pos: [number, number] = [Number(rep.longitude), Number(rep.latitude)]
      const html = variant === 'full' ? fullClusterHtml(cluster.points.length) : clusterHtml(cluster.points.length)

      const marker = new M.Marker({
        position: pos,
        content: html,
        offset: new M.Pixel(0, 0),
        anchor: 'center',
        zIndex: 120,
      })
      marker.on('click', () => zoomIntoCluster(cluster))
      m.add(marker)
      clustersRef.current.push(marker)

      fetchWeather(rep, weather => {
        if (clustersRef.current.includes(marker)) {
          marker.setContent(
            variant === 'full'
              ? fullClusterHtml(cluster.points.length, weather)
              : clusterHtml(cluster.points.length, weather),
          )
        }
      })
    },
    [map, AMap, fetchWeather, zoomIntoCluster],
  )

  const update = useCallback(() => {
    const m = map.current
    const M = AMap.current
    if (!m || !M) return

    const tier = tierFor(m.getZoom())
    if (tierRef.current !== tier) {
      clearBadges()
      clearClusters()
      if (tierRef.current === 'city' && tier !== 'city') {
        cityGroupRef.current = null
        onCityCardRef.current?.(null)
      }
      tierRef.current = tier
    }

    const bounds = m.getBounds()
    const visiblePoints = points.filter(pt => bounds.contains(new M.LngLat(Number(pt.longitude), Number(pt.latitude))))

    // City tier: show the city weather card in the top-left and no weather markers.
    if (tier === 'city') {
      clearBadges()
      clearClusters()
      if (visiblePoints.length === 0) {
        if (cityGroupRef.current) {
          cityGroupRef.current = null
          onCityCardRef.current?.(null)
        }
        return
      }
      const groups = groupPointsByCity(visiblePoints, fallbackCity)
      const dominant = groups.reduce((best, g) => (g.points.length > best.points.length ? g : best), groups[0])
      cityGroupRef.current = dominant
      fetchWeather(dominant.representative, weather => {
        if (cityGroupRef.current?.city === dominant.city) {
          onCityCardRef.current?.({ city: dominant.city, weather })
        }
      })
      return
    }

    // Cluster tier, zoom < 9: screen-distance clustering with large bubbles.
    if (tier === 'cluster') {
      clearBadges()
      clearClusters()
      const clusters = screenCluster(visiblePoints, m, CLUSTER_PX * 1.5)
      clusters.forEach(c => createClusterMarker(c, 'cluster'))
      return
    }

    // Full tier, zoom 9-13: compact bubbles for nearby points and badges for separate points.
    clearClusters()
    const clusters = screenCluster(visiblePoints, m, CLUSTER_PX)
    const singlePts = clusters.filter(c => c.points.length === 1)
    const multiClusters = clusters.filter(c => c.points.length > 1)

    // Mark points inside clusters so createBadge can skip them.
    const newClusterPtIds = new Set<string>()
    multiClusters.forEach(c => c.points.forEach(p => newClusterPtIds.add(p.id)))
    clusterPtIdsRef.current = newClusterPtIds

    // Remove badges that are no longer visible.
    const singlePtIds = new Set(singlePts.map(c => c.points[0].id))
    badgesRef.current.filter(b => !singlePtIds.has(b._ptId)).forEach(b => m.remove(b))
    badgesRef.current = badgesRef.current.filter(b => singlePtIds.has(b._ptId))

    // Create bubbles for multi-point clusters.
    multiClusters.forEach(c => createClusterMarker(c, 'full'))

    // Create badges for separate points after async weather data arrives; createBadge rechecks clusterPtIdsRef.
    for (const c of singlePts) {
      fetchWeather(c.points[0], weather => createBadge(c.points[0], weather))
    }
  }, [points, fallbackCity, map, AMap, clearBadges, clearClusters, createBadge, createClusterMarker, fetchWeather])

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return

    const handler = () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(update, DEBOUNCE_MS)
    }

    handler() // Initial render.

    m.on('moveend', handler)
    m.on('zoomend', handler)
    return () => {
      m.off('moveend', handler)
      m.off('zoomend', handler)
      if (timerRef.current) clearTimeout(timerRef.current)
      clearBadges()
      clearClusters()
      onCityCardRef.current?.(null)
    }
  }, [map, ready, update, clearBadges, clearClusters])

  // Re-render when points or fallbackCity changes.
  useEffect(() => {
    if (ready) update()
  }, [points, fallbackCity, ready, update])
}
