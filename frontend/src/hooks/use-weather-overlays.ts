import { useEffect, useRef, useCallback } from 'react'
import type { MutableRefObject } from 'react'
import type { PlanPoint } from '../api/points'
import { weatherApi, type WeatherData } from '../api/weather'

interface UseWeatherOverlaysOptions {
  map: MutableRefObject<any>
  AMap: MutableRefObject<any>
  ready: boolean
  points: PlanPoint[]
  onBadgeClick: (pointId: string, data: WeatherData, cx: number, cy: number) => void
}

const MIN_ZOOM = 12
const DEBOUNCE_MS = 600

const weatherCache = new Map<string, { data: WeatherData; ts: number }>()
const CACHE_TTL = 30 * 60 * 1000

function cacheKey(lat: number, lng: number) {
  return `${Math.round(lat * 100)},${Math.round(lng * 100)}`
}

function iconHtml(icon: string, temp: number): string {
  const code = icon.replace(/[dn]$/, '')
  let svg = ''
  const a = '#F0C27F', s = '#C4BFB4', sk = '#5BA4B5', dk = '#9BAFB8'
  switch (code) {
    case '01':
      svg = `<circle cx="12" cy="12" r="4.5" fill="${a}"/><g stroke="${a}" stroke-width="1.8" stroke-linecap="round"><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/></g>`
      break
    case '02':
      svg = `<circle cx="10" cy="9" r="3.5" fill="${a}"/><path d="M8 16a3 3 0 0 1 2.5-3 2 2 0 0 1 4 1A2.2 2.2 0 0 1 15 18.5H8.3A2.8 2.8 0 0 1 8 16z" fill="${s}" opacity="0.5"/>`
      break
    case '03': case '04':
      svg = `<path d="M7 14.5a4.5 4.5 0 0 1 4-4.5 3.5 3.5 0 0 1 6.2 1.5A3.5 3.5 0 0 1 18 18H7.5A4 4 0 0 1 7 14.5z" fill="${s}"/>`
      break
    case '09': case '10':
      svg = `<path d="M7 13a4 4 0 0 1 3.5-4 3 3 0 0 1 5.5 1.5A3 3 0 0 1 17 16H7.5A3.5 3.5 0 0 1 7 13z" fill="${dk}"/><line x1="9" y1="18" x2="8.2" y2="21" stroke="${sk}" stroke-width="1.5" stroke-linecap="round"/><line x1="12" y1="18" x2="11.2" y2="21" stroke="${sk}" stroke-width="1.5" stroke-linecap="round"/>`
      break
    case '11':
      svg = `<path d="M7 11a4 4 0 0 1 3.5-4 3 3 0 0 1 5.5 1.5A3 3 0 0 1 17 14H7.5A3.5 3.5 0 0 1 7 11z" fill="${dk}"/><polyline points="12,15 10,19 13,19 11,23" stroke="${a}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`
      break
    default:
      svg = `<circle cx="10" cy="9" r="3.5" fill="${a}"/><path d="M8 16a3 3 0 0 1 2.5-3 2 2 0 0 1 4 1A2.2 2.2 0 0 1 15 18.5H8.3A2.8 2.8 0 0 1 8 16z" fill="${s}" opacity="0.5"/>`
  }

  return `<div style="
    display:flex;align-items:center;gap:4px;
    background:rgba(255,252,245,0.92);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);
    border-radius:10px;padding:4px 8px 4px 6px;
    box-shadow:0 1px 6px rgba(0,0,0,0.1),0 0 0 0.5px rgba(0,0,0,0.04);
    cursor:pointer;white-space:nowrap;user-select:none;
  "><svg width="15" height="15" viewBox="0 0 24 24" fill="none">${svg}</svg><span style="font-size:11px;font-weight:700;color:#2B2D2E;line-height:1">${Math.round(temp)}°</span></div>`
}

export function useWeatherOverlays({ map, AMap, ready, points, onBadgeClick }: UseWeatherOverlaysOptions) {
  const badgesRef = useRef<any[]>([])
  const timerRef = useRef<ReturnType<typeof setTimeout>>()
  const pendingRef = useRef(new Set<string>())
  const dataRef = useRef(new Map<string, WeatherData>())
  const onBadgeClickRef = useRef(onBadgeClick)
  onBadgeClickRef.current = onBadgeClick

  const clearBadges = useCallback(() => {
    const m = map.current
    if (m) badgesRef.current.forEach(b => m.remove(b))
    badgesRef.current = []
  }, [map])

  const createBadge = useCallback((pt: PlanPoint, weather: WeatherData) => {
    const m = map.current
    const M = AMap.current
    if (!m || !M) return

    const existing = badgesRef.current.find(b => b._ptId === pt.id)
    if (existing) return

    const marker = new M.Marker({
      position: [Number(pt.longitude), Number(pt.latitude)],
      content: iconHtml(weather.current.icon, weather.current.temp),
      offset: new M.Pixel(15, -35),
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

  const updateBadges = useCallback(async () => {
    const m = map.current
    if (!m || !AMap.current) return

    const zoom = m.getZoom()
    if (zoom < MIN_ZOOM) {
      clearBadges()
      return
    }

    const bounds = m.getBounds()
    const visiblePoints = points.filter(pt => {
      const lngLat = new AMap.current.LngLat(Number(pt.longitude), Number(pt.latitude))
      return bounds.contains(lngLat)
    })

    const visibleIds = new Set(visiblePoints.map(p => p.id))
    const toRemove = badgesRef.current.filter(b => !visibleIds.has(b._ptId))
    toRemove.forEach(b => { m.remove(b) })
    badgesRef.current = badgesRef.current.filter(b => visibleIds.has(b._ptId))

    for (const pt of visiblePoints) {
      const key = cacheKey(pt.latitude, pt.longitude)
      const cached = weatherCache.get(key)
      if (cached && Date.now() - cached.ts < CACHE_TTL) {
        dataRef.current.set(pt.id, cached.data)
        createBadge(pt, cached.data)
        continue
      }

      if (pendingRef.current.has(pt.id)) continue
      pendingRef.current.add(pt.id)

      weatherApi.getWeather(pt.latitude, pt.longitude)
        .then(({ data: resp }) => {
          const weather = resp.data
          weatherCache.set(key, { data: weather, ts: Date.now() })
          dataRef.current.set(pt.id, weather)
          createBadge(pt, weather)
        })
        .catch(() => {})
        .finally(() => { pendingRef.current.delete(pt.id) })
    }
  }, [points, map, AMap, clearBadges, createBadge])

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return

    const handler = () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(updateBadges, DEBOUNCE_MS)
    }

    // Initial check
    handler()

    m.on('moveend', handler)
    m.on('zoomend', handler)
    return () => {
      m.off('moveend', handler)
      m.off('zoomend', handler)
      if (timerRef.current) clearTimeout(timerRef.current)
      clearBadges()
    }
  }, [map, ready, updateBadges, clearBadges])

  // Re-run when points change
  useEffect(() => {
    if (ready) updateBadges()
  }, [points, ready, updateBadges])
}
