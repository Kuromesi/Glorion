import { useEffect, useRef, useState } from 'react'
import AMapLoader from '@amap/amap-jsapi-loader'

interface UseAMapOptions {
  containerId: string
  center?: [number, number]
  zoom?: number
}

export function useAMap({ containerId, center = [121.4737, 31.2304], zoom = 13 }: UseAMapOptions) {
  const mapRef = useRef<any>(null)
  const AMapRef = useRef<any>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let destroyed = false

    // 高德 JS API 2.0 安全密钥配置
    ;(window as any)._AMapSecurityConfig = {
      securityJsCode: import.meta.env.VITE_AMAP_SECURITY_JSCODE || '',
    }

    AMapLoader.load({
      key: import.meta.env.VITE_AMAP_JS_KEY || '',
      version: '2.0',
      plugins: ['AMap.Scale', 'AMap.ToolBar'],
    }).then((AMap: any) => {
      if (destroyed) return
      AMapRef.current = AMap

      const map = new AMap.Map(containerId, {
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
      if (mapRef.current) {
        mapRef.current.destroy()
        mapRef.current = null
      }
    }
  }, [containerId])

  return { map: mapRef, AMap: AMapRef, ready }
}
