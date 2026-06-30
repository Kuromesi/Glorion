import { useEffect, useRef, useState, useCallback } from 'react'
import AMapLoader from '@amap/amap-jsapi-loader'

interface UseAMapOptions {
  center?: [number, number]
  zoom?: number
}

export function useAMap({ center = [121.4737, 31.2304], zoom = 13 }: UseAMapOptions = {}) {
  const mapRef = useRef<any>(null)
  const AMapRef = useRef<any>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [ready, setReady] = useState(false)

  const setContainerRef = useCallback((node: HTMLDivElement | null) => {
    containerRef.current = node
  }, [])

  useEffect(() => {
    if (!containerRef.current) return

    let destroyed = false
    const container = containerRef.current

    ;(window as any)._AMapSecurityConfig = {
      securityJsCode: import.meta.env.VITE_AMAP_SECURITY_JSCODE || '',
    }

    AMapLoader.load({
      key: import.meta.env.VITE_AMAP_JS_KEY || '',
      version: '2.0',
      plugins: ['AMap.Scale', 'AMap.ToolBar'],
    }).then((AMap: any) => {
      if (destroyed || !container) return
      AMapRef.current = AMap

      const map = new AMap.Map(container, {
        viewMode: '2D',
        zoom,
        center,
      })

      map.addControl(new AMap.Scale())
      mapRef.current = map
      setReady(true)
    }).catch((e: any) => {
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
  }, [containerRef.current])

  return { map: mapRef, AMap: AMapRef, ready, containerRef: setContainerRef }
}
