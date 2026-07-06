import { useEffect, useRef, useState, useCallback } from 'react'
import AMapLoader from '@amap/amap-jsapi-loader'
import { getStoredTheme } from '../utils/theme'

interface UseAMapOptions {
  center?: [number, number]
  zoom?: number
}

export function useAMap({ center = [121.4737, 31.2304], zoom = 13 }: UseAMapOptions = {}) {
  const mapRef = useRef<any>(null)
  const AMapRef = useRef<any>(null)
  const initialCenterRef = useRef(center)
  const initialZoomRef = useRef(zoom)
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const [ready, setReady] = useState(false)

  const setContainerRef = useCallback((node: HTMLDivElement | null) => {
    setContainer(node)
  }, [])

  useEffect(() => {
    if (!container) return

    let destroyed = false

    ;(window as any)._AMapSecurityConfig = {
      securityJsCode: import.meta.env.VITE_AMAP_SECURITY_JSCODE || '',
    }

    AMapLoader.load({
      key: import.meta.env.VITE_AMAP_JS_KEY || '',
      version: '2.0',
      plugins: ['AMap.Scale', 'AMap.Geolocation'],
    })
      .then((AMap: any) => {
        if (destroyed || !container) return
        AMapRef.current = AMap

        const map = new AMap.Map(container, {
          viewMode: '2D',
          zoom: initialZoomRef.current,
          center: initialCenterRef.current,
          isHotspot: true,
          // Dark base map in dark theme. Read once at creation — the theme toggle lives on
          // a different screen than the map, so it can't change while a map is mounted.
          mapStyle: getStoredTheme().mode === 'dark' ? 'amap://styles/dark' : 'amap://styles/normal',
        })

        // Scale defaults to left-bottom, colliding with the AMap logo/copyright there.
        // Lift it above the copyright row (which sits at bottom:24 via index.css).
        map.addControl(new AMap.Scale({ position: { bottom: '48px', left: '10px' } }))
        mapRef.current = map
        setReady(true)
      })
      .catch((e: any) => {
        console.error('AMap load failed:', e)
      })

    return () => {
      destroyed = true
      setReady(false)
      if (mapRef.current) {
        mapRef.current.destroy()
        mapRef.current = null
      }
    }
  }, [container])

  return { map: mapRef, AMap: AMapRef, ready, containerRef: setContainerRef }
}
