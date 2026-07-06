import { useRef, useState, useEffect, useCallback, type CSSProperties } from 'react'
import gsap from 'gsap'
import { getActiveColors } from '../utils/theme'

interface Props {
  map: React.MutableRefObject<any>
  AMap: React.MutableRefObject<any>
  ready: boolean
}

export default function LocateButton({ map, AMap, ready }: Props) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const arrowRef = useRef<SVGSVGElement>(null)
  const markerRef = useRef<any>(null)
  const circleRef = useRef<any>(null)
  const [rotation, setRotation] = useState(0)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const handler = () => setRotation(m.getRotation() || 0)
    m.on('rotatechange', handler)
    handler()
    return () => {
      m.off('rotatechange', handler)
    }
  }, [map, ready])

  const handleClick = useCallback(() => {
    const m = map.current
    const A = AMap.current
    if (!m || !A || locating) return

    setLocating(true)
    if (btnRef.current) {
      gsap.fromTo(btnRef.current, { scale: 0.9 }, { scale: 1, duration: 0.4, ease: 'back.out(2)' })
    }

    const geo = new A.Geolocation({
      enableHighAccuracy: true,
      timeout: 8000,
    })

    geo.getCurrentPosition((status: string, result: any) => {
      if (status === 'complete' && result.position) {
        const pos = result.position
        m.setCenter(pos, false, 300)
        m.setRotation(0, true, 400)

        if (markerRef.current) markerRef.current.setPosition(pos)
        else {
          const dot = document.createElement('div')
          dot.className = 'locate-dot'
          markerRef.current = new A.Marker({
            position: pos,
            content: dot,
            offset: new A.Pixel(-7, -7),
            zIndex: 200,
          })
          m.add(markerRef.current)
        }

        if (circleRef.current) {
          circleRef.current.setCenter(pos)
          circleRef.current.setRadius(result.accuracy || 100)
        } else {
          const primary = getActiveColors().primary
          circleRef.current = new A.Circle({
            center: pos,
            radius: result.accuracy || 100,
            fillColor: primary,
            fillOpacity: 0.06,
            strokeColor: primary,
            strokeOpacity: 0.15,
            strokeWeight: 1,
            zIndex: 50,
          })
          m.add(circleRef.current)
        }
      } else {
        const msg = result?.message?.includes('permission denied')
          ? '定位权限被拒绝，请在系统设置中开启'
          : '定位失败，请检查网络或稍后重试'
        setError(msg)
        setTimeout(() => setError(null), 3000)
      }
      setLocating(false)
    })
  }, [AMap, map, locating])

  useEffect(() => {
    if (arrowRef.current) {
      gsap.to(arrowRef.current, { rotation: -rotation, duration: 0.3, ease: 'power2.out' })
    }
  }, [rotation])

  const style: CSSProperties = {
    position: 'absolute',
    bottom: 124,
    right: 14,
    zIndex: 8,
    width: 44,
    height: 44,
    borderRadius: '50%',
    background: locating ? 'var(--primary-05)' : 'var(--glass-bg)',
    backdropFilter: 'blur(12px)',
    WebkitBackdropFilter: 'blur(12px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 3px 14px rgba(0,0,0,0.1)',
    border: 'none',
    cursor: 'pointer',
    transition: 'background 0.2s',
  }

  const toastStyle: CSSProperties = {
    position: 'absolute',
    bottom: 176,
    right: 14,
    zIndex: 8,
    background: 'rgba(43,45,46,0.88)',
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
    color: '#fff',
    fontSize: 12,
    fontWeight: 500,
    padding: '8px 14px',
    borderRadius: 12,
    whiteSpace: 'nowrap',
    boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
  }

  return (
    <>
      {error && <div style={toastStyle}>{error}</div>}
      <button ref={btnRef} aria-label="定位到当前位置" onClick={handleClick} style={style}>
        <svg ref={arrowRef} width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 3L4.5 20.5L12 17L19.5 20.5L12 3Z"
            fill="var(--primary)"
            stroke="var(--primary)"
            strokeWidth="0.5"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </>
  )
}
