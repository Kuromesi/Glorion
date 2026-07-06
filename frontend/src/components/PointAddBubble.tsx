import { useRef, useEffect, useState, type CSSProperties } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { dayColor, type PointTypeKey } from '../utils/constants'
import { bubblePanel, bubbleCaret, bubbleShellY } from '../utils/bubble-styles'
import { useBubbleClamp } from '../hooks/use-bubble-clamp'
import BubbleTypeSelector from './BubbleTypeSelector'
import Dropdown from './Dropdown'
import { mapApi } from '../api/map'

gsap.registerPlugin(useGSAP)

interface Props {
  x: number
  y: number
  lng: number
  lat: number
  city: string | null
  dayCount: number
  defaultDay?: number
  onConfirm: (name: string, typeKey: string | null, dayIndex: number) => void
  onClose: () => void
}

export default function PointAddBubble({
  x,
  y,
  lng,
  lat,
  city,
  dayCount,
  defaultDay,
  onConfirm,
  onClose,
}: Props) {
  const innerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const [above, setAbove] = useState(true)
  const [name, setName] = useState('')
  const [selectedType, setSelectedType] = useState<PointTypeKey | null>(null)
  const clampedDefault = Math.min(Math.max(1, defaultDay ?? 1), Math.max(1, dayCount))
  const [selectedDay, setSelectedDay] = useState<number>(clampedDefault)
  const [geoLabel, setGeoLabel] = useState<string | null>(city ?? null)
  const { ref: shellRef, shellLeft, shellTransform, caret: caretPos } = useBubbleClamp(x, y, above)

  useEffect(() => {
    setAbove(y > 140)
  }, [y])

  useEffect(() => {
    let cancelled = false
    mapApi
      .reverseGeocode(lng, lat)
      .then(({ data }) => {
        if (cancelled) return
        const d = data.data
        const label = [d.district, d.street].filter(Boolean).join(' ') || d.formatted_address
        if (label) setGeoLabel(label)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [lng, lat])

  useGSAP(
    () => {
      if (innerRef.current) {
        gsap.from(innerRef.current, { scale: 0.85, autoAlpha: 0, duration: 0.2, ease: 'back.out(1.7)' })
      }
    },
    { scope: innerRef },
  )

  useEffect(() => {
    const skipRef = { current: true }
    requestAnimationFrame(() => {
      skipRef.current = false
    })
    const handler = (e: MouseEvent) => {
      if (skipRef.current) return
      if (innerRef.current && !innerRef.current.contains(e.target as Node)) onCloseRef.current()
    }
    const keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('keydown', keyHandler)
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('keydown', keyHandler)
    }
  }, [])

  const shell: CSSProperties = {
    position: 'absolute',
    left: shellLeft,
    top: bubbleShellY(y, above),
    transform: shellTransform,
    zIndex: 100,
  }

  const panel: CSSProperties = {
    ...bubblePanel,
    width: 250,
    padding: 14,
    position: 'relative',
  }

  const caret: CSSProperties = bubbleCaret(above, caretPos)
  const canSubmit = name.trim().length > 0

  return (
    <div ref={shellRef} style={shell}>
      <div ref={innerRef} style={panel} onClick={e => e.stopPropagation()}>
        <div style={caret} />

        <input
          ref={inputRef}
          type="text"
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="输入地点名称…"
          onKeyDown={e => {
            if (e.key === 'Enter' && canSubmit) onConfirm(name.trim(), selectedType, selectedDay)
          }}
          autoFocus
          style={{
            width: '100%',
            border: 'none',
            borderBottom: '1.5px solid var(--border)',
            background: 'transparent',
            fontSize: 14,
            fontWeight: 700,
            color: 'var(--text)',
            letterSpacing: '-0.01em',
            padding: '2px 0 5px',
            outline: 'none',
            fontFamily: 'var(--font-body)',
            transition: 'border-color 0.15s',
          }}
          onFocus={e => (e.currentTarget.style.borderBottomColor = 'var(--primary)')}
          onBlur={e => (e.currentTarget.style.borderBottomColor = 'var(--border)')}
        />

        {geoLabel && (
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, display: 'flex', gap: 4, lineHeight: 1.35 }}>
            <span aria-hidden>📍</span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{geoLabel}</span>
          </div>
        )}

        <div style={{ height: 1, background: 'var(--border)', margin: '11px 0 12px' }} />

        <div
          style={{
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'var(--text-faint)',
            marginBottom: 6,
          }}
        >
          类型
        </div>
        <BubbleTypeSelector value={selectedType} onChange={setSelectedType} />

        <div
          style={{
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'var(--text-faint)',
            margin: '12px 0 6px',
          }}
        >
          所属天
        </div>
        <Dropdown
          value={String(selectedDay)}
          options={Array.from({ length: Math.max(1, dayCount) }, (_, i) => ({
            key: String(i + 1),
            label: `Day ${i + 1}`,
            icon: '',
            color: dayColor(i + 1),
          }))}
          onChange={val => {
            if (val) setSelectedDay(Number(val))
          }}
        />

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 14 }}>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => canSubmit && onConfirm(name.trim(), selectedType, selectedDay)}
            style={{
              flex: 1,
              background: canSubmit ? 'var(--primary)' : 'var(--text-faint)',
              color: '#fff',
              border: 'none',
              borderRadius: 10,
              padding: 10,
              fontSize: 13.5,
              fontWeight: 700,
              cursor: canSubmit ? 'pointer' : 'not-allowed',
              fontFamily: 'var(--font-body)',
              boxShadow: canSubmit ? '0 2px 8px color-mix(in srgb, var(--primary) 22%, transparent)' : 'none',
              transition: 'all 0.14s',
            }}
          >
            添加到行程
          </button>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-muted)',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              padding: '8px 6px',
              fontFamily: 'var(--font-body)',
            }}
          >
            取消
          </button>
        </div>
      </div>
    </div>
  )
}
