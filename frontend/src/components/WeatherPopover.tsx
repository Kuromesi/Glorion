import { useRef, useEffect, useLayoutEffect, useState, useCallback } from 'react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import type { WeatherData } from '../api/weather'
import { WeatherIcon, weatherRibbonColor } from '../utils/weather-icons'

interface WeatherPopoverProps {
  data: WeatherData
  pointName: string
  x: number
  y: number
  onClose: () => void
}

export default function WeatherPopover({ data, pointName, x, y, onClose }: WeatherPopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const EDGE = 8
  const POPOVER_WIDTH = 290
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 844
  // Prefer the side with more vertical room, constrain height to that side, and scroll internally when expanded.
  const above = y > viewportH / 2
  const maxPopoverHeight = Math.max((above ? y - 44 : viewportH - (y + 14)) - EDGE, 160)

  useGSAP(() => {
    // Animate the inner card, NOT `ref` (the shell): the shell carries the positioning
    // transform (translateX(-50%)[/translateY(-100%)]) and gsap.from would freeze/clobber it,
    // mispositioning the popover — the transform-conflict trap documented in MapPopover.
    if (!cardRef.current) return
    gsap.from(cardRef.current, {
      scale: 0.85,
      autoAlpha: 0,
      duration: 0.35,
      ease: 'back.out(1.7)',
      transformOrigin: above ? 'center bottom' : 'center top',
    })
  }, [])

  // Correct horizontal overflow using the known width instead of getBoundingClientRect during the entry scale animation.
  // Vertical overflow is handled by maxHeight and internal scrolling.
  useLayoutEffect(() => {
    if (!ref.current) return
    const el = ref.current
    const half = POPOVER_WIDTH / 2 // The popover is centered on x with translateX(-50%).
    const vw = window.innerWidth
    let left = x
    if (x - half < EDGE) left = EDGE + half
    else if (x + half > vw - EDGE) left = vw - EDGE - half
    if (left !== x) el.style.left = `${left}px`
  }, [x])

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const skipRef = { current: true }
    requestAnimationFrame(() => {
      skipRef.current = false
    })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    const onClick = (e: MouseEvent) => {
      if (skipRef.current) return
      if (ref.current && !ref.current.contains(e.target as Node)) onCloseRef.current()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClick)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClick)
    }
  }, [])

  const toggleExpand = useCallback(() => setExpanded(prev => !prev), [])
  const { current: cur } = { current: data.current }
  const forecast = data.forecast

  // Shell owns the positioning transform; it is never the GSAP target (see useGSAP above).
  const shellStyle: React.CSSProperties = {
    position: 'absolute',
    left: x,
    top: above ? y - 44 : y + 14,
    transform: above ? 'translateX(-50%) translateY(-100%)' : 'translateX(-50%)',
    width: POPOVER_WIDTH,
    zIndex: 50,
  }

  // Inner card — the GSAP scale/fade target. Carries the visual chrome + internal scroll.
  const cardStyle: React.CSSProperties = {
    background: 'rgba(255,252,245,0.96)',
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
    borderRadius: 16,
    boxShadow: '0 8px 32px rgba(0,0,0,0.14), 0 2px 8px rgba(0,0,0,0.08), 0 0 0 0.5px rgba(0,0,0,0.04)',
    maxHeight: maxPopoverHeight,
    overflowX: 'hidden',
    overflowY: 'auto',
    transformOrigin: above ? 'center bottom' : 'center top',
  }

  const caretStyle: React.CSSProperties = {
    position: 'absolute',
    [above ? 'bottom' : 'top']: -6,
    left: '50%',
    transform: 'translateX(-50%) rotate(45deg)',
    width: 12,
    height: 12,
    background: 'rgba(255,252,245,0.96)',
    boxShadow: above ? '2px 2px 4px rgba(0,0,0,0.05)' : '-2px -2px 4px rgba(0,0,0,0.05)',
  }

  return (
    <div ref={ref} style={shellStyle} onMouseDown={e => e.stopPropagation()}>
      <div ref={cardRef} style={cardStyle}>
        {/* Weather ribbon */}
        <div style={{ height: 3, borderRadius: '16px 16px 0 0', background: weatherRibbonColor(cur.icon) }} />

        <div style={{ padding: '14px 16px 10px' }}>
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 12 }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{pointName}</span>
            <span
              style={{
                fontSize: 9,
                fontWeight: 600,
                color: 'var(--primary)',
                background: 'color-mix(in srgb, var(--primary) 8%, transparent)',
                padding: '2px 6px',
                borderRadius: 4,
                letterSpacing: 0.3,
              }}
            >
              现在
            </span>
            <button
              aria-label="关闭天气详情"
              onClick={onClose}
              style={{
                marginLeft: 'auto',
                width: 44,
                height: 44,
                borderRadius: 8,
                border: 'none',
                background: 'rgba(0,0,0,0.04)',
                color: 'var(--text-faint)',
                fontSize: 13,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              &times;
            </button>
          </div>

          {/* Current weather */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 14 }}>
            <WeatherIcon icon={cur.icon} size={48} />
            <div>
              <div style={{ fontSize: 36, fontWeight: 700, color: 'var(--text)', lineHeight: 1, letterSpacing: 0 }}>
                {Math.round(cur.temp)}
                <span style={{ fontSize: 16, fontWeight: 500, color: 'var(--text-muted)', letterSpacing: 0 }}>°C</span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                {cur.condition} · 体感 {Math.round(cur.feels_like)}°
              </div>
            </div>
          </div>

          {/* Data chips */}
          <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
            {[
              { val: `${cur.wind_speed} km/h`, label: '风速' },
              { val: `${cur.humidity}%`, label: '湿度' },
              { val: `${cur.uv_index || '-'}`, label: 'UV' },
            ].map(d => (
              <div
                key={d.label}
                style={{
                  flex: 1,
                  background: 'rgba(43,45,46,0.03)',
                  borderRadius: 8,
                  padding: '7px 6px',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', lineHeight: 1 }}>{d.val}</div>
                <div style={{ fontSize: 9, color: 'var(--text-faint)', marginTop: 3, fontWeight: 500 }}>{d.label}</div>
              </div>
            ))}
          </div>

          <div style={{ height: 1, background: 'var(--border)', marginBottom: 12 }} />

          {/* 5-day strip */}
          <div
            style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-faint)', letterSpacing: 0.3, marginBottom: 8 }}
          >
            未来 {forecast.length} 天
          </div>
          <div style={{ display: 'flex' }}>
            {forecast.slice(0, 5).map((day, i) => (
              <div
                key={day.date}
                style={{
                  flex: 1,
                  textAlign: 'center',
                  padding: '6px 2px 4px',
                  borderRadius: 8,
                  background: i === 0 ? 'color-mix(in srgb, var(--primary) 5%, transparent)' : 'transparent',
                }}
              >
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: i === 0 ? 600 : 500,
                    color: i === 0 ? 'var(--primary)' : 'var(--text-muted)',
                    marginBottom: 5,
                  }}
                >
                  {day.day_name}
                </div>
                <WeatherIcon icon={day.icon} size={20} style={{ margin: '0 auto 4px', display: 'block' }} />
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text)', lineHeight: 1 }}>
                  {Math.round(day.temp_high)}°
                </div>
                <div style={{ fontSize: 10, color: 'var(--text-faint)', marginTop: 2, lineHeight: 1 }}>
                  {Math.round(day.temp_low)}°
                </div>
              </div>
            ))}
          </div>

          {/* Expand button */}
          {forecast.length > 5 && (
            <button
              aria-label={expanded ? '收起天气详情' : '展开天气详情'}
              onClick={toggleExpand}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                width: '100%',
                minHeight: 44,
                padding: 8,
                border: 'none',
                background: 'color-mix(in srgb, var(--primary) 5%, transparent)',
                color: 'var(--primary)',
                fontSize: 11,
                fontWeight: 600,
                fontFamily: 'var(--font-body)',
                borderRadius: 8,
                cursor: 'pointer',
                marginTop: 6,
              }}
            >
              {expanded ? '收起详情' : `查看 ${forecast.length} 天详情`}
              <span
                style={{ fontSize: 10, transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
              >
                ↓
              </span>
            </button>
          )}

          {/* Expanded forecast list */}
          <div
            style={{
              maxHeight: expanded ? forecast.length * 48 + 24 : 0,
              overflow: 'hidden',
              transition: 'max-height 0.35s ease',
            }}
          >
            <div style={{ paddingTop: 8 }}>
              {forecast.map((day, i) => {
                const range = Math.max(...forecast.map(d => d.temp_high)) - Math.min(...forecast.map(d => d.temp_low))
                const minTemp = Math.min(...forecast.map(d => d.temp_low))
                const barLeft = range > 0 ? ((day.temp_low - minTemp) / range) * 100 : 0
                const barWidth = range > 0 ? ((day.temp_high - day.temp_low) / range) * 100 : 50

                return (
                  <div
                    key={day.date}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 0',
                      borderTop: i > 0 ? '1px solid rgba(0,0,0,0.04)' : 'none',
                    }}
                  >
                    <div
                      style={{
                        width: 42,
                        fontSize: 11,
                        fontWeight: i === 0 ? 600 : 500,
                        color: i === 0 ? 'var(--primary)' : 'var(--text-muted)',
                        flexShrink: 0,
                      }}
                    >
                      {day.day_name}
                    </div>
                    <WeatherIcon icon={day.icon} size={20} />
                    <div style={{ flex: 1, fontSize: 11, color: 'var(--text-muted)', minWidth: 0 }}>
                      {day.condition}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                      <span
                        style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', width: 26, textAlign: 'right' }}
                      >
                        {Math.round(day.temp_high)}°
                      </span>
                      <div
                        style={{
                          width: 48,
                          height: 4,
                          background: 'var(--border)',
                          borderRadius: 2,
                          position: 'relative',
                        }}
                      >
                        <div
                          style={{
                            position: 'absolute',
                            top: 0,
                            height: 4,
                            borderRadius: 2,
                            background: 'linear-gradient(90deg, var(--info), #F0C27F)',
                            left: `${barLeft}%`,
                            width: `${Math.max(barWidth, 10)}%`,
                          }}
                        />
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--text-faint)', width: 26, textAlign: 'right' }}>
                        {Math.round(day.temp_low)}°
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: 10,
                        color: 'var(--info)',
                        width: 28,
                        textAlign: 'right',
                        flexShrink: 0,
                        fontWeight: day.precipitation > 50 ? 600 : 400,
                      }}
                    >
                      {day.precipitation}%
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      <div style={caretStyle} />
    </div>
  )
}
