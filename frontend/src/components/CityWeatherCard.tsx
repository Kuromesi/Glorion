import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import type { WeatherData } from '../api/weather'
import { WeatherIcon } from '../utils/weather-icons'

interface CityWeatherCardProps {
  city: string
  weather: WeatherData
  onClick?: () => void
}

export default function CityWeatherCard({ city, weather, onClick }: CityWeatherCardProps) {
  const ref = useRef<HTMLDivElement>(null)
  const { current } = weather
  const ribbon =
    current.icon.includes('01') || current.icon.includes('02')
      ? 'linear-gradient(90deg, #F0C27F, #F5D99A, #F0C27F)'
      : 'linear-gradient(90deg, #C4BFB4, #D4D0C8, #C4BFB4)'

  useGSAP(() => {
    if (!ref.current) return
    gsap.from(ref.current, {
      x: -20,
      autoAlpha: 0,
      duration: 0.35,
      ease: 'back.out(1.7)',
    })
  }, [city])

  return (
    <div
      ref={ref}
      onClick={onClick}
      style={{
        position: 'absolute',
        top: 112,
        left: 14,
        zIndex: 20,
        width: 156,
        borderRadius: 16,
        overflow: 'hidden',
        background: 'var(--glass-bg)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        boxShadow: '0 4px 20px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.04)',
        cursor: 'pointer',
      }}
    >
      <div style={{ height: 4, background: ribbon }} />
      <div style={{ padding: '10px 12px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text)' }}>{city}</span>
          <span
            style={{
              fontSize: 8,
              fontWeight: 600,
              color: 'var(--primary)',
              background: 'var(--primary-10)',
              padding: '2px 6px',
              borderRadius: 8,
            }}
          >
            当前区域
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <WeatherIcon icon={current.icon} size={30} />
          <div>
            <div style={{ fontSize: 26, fontWeight: 700, color: 'var(--text)', lineHeight: 1 }}>
              {Math.round(current.temp)}°
            </div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 600 }}>{current.condition}</div>
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            gap: 10,
            fontSize: 9,
            color: 'var(--text-muted)',
            fontWeight: 500,
            borderTop: '1px solid var(--border)',
            paddingTop: 6,
            marginTop: 6,
          }}
        >
          <span>💨 {current.wind_speed}km/h</span>
          <span>💧 {current.humidity}%</span>
        </div>
      </div>
    </div>
  )
}
