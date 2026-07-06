import { useRef, useEffect, useState, type CSSProperties } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { TYPE_META, dayColor, type PointTypeKey } from '../utils/constants'
import { bubblePanel, bubbleCaret, bubbleShellY } from '../utils/bubble-styles'
import { useBubbleClamp } from '../hooks/use-bubble-clamp'
import BubbleTypeSelector from './BubbleTypeSelector'
import Dropdown from './Dropdown'

gsap.registerPlugin(useGSAP)

interface Props {
  name: string
  category: string | null
  address: string | null
  guessedType: PointTypeKey | null
  x: number
  y: number
  dayCount: number
  defaultDay?: number
  onConfirm: (typeKey: string | null, dayIndex: number) => void
  onClose: () => void
}

export default function POIAddBubble({
  name,
  category,
  address,
  guessedType,
  x,
  y,
  dayCount,
  defaultDay,
  onConfirm,
  onClose,
}: Props) {
  const innerRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const [above, setAbove] = useState(true)
  const [selectedType, setSelectedType] = useState<PointTypeKey | null>(guessedType)
  const clampedDefault = Math.min(Math.max(1, defaultDay ?? 1), Math.max(1, dayCount))
  const [selectedDay, setSelectedDay] = useState<number>(clampedDefault)
  const { ref: shellRef, shellLeft, shellTransform, caret: caretPos } = useBubbleClamp(x, y, above)

  useEffect(() => {
    setAbove(y > 140)
  }, [y])

  useEffect(() => {
    if (guessedType !== null) setSelectedType(guessedType)
  }, [guessedType])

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
  const selectedMeta = selectedType ? TYPE_META[selectedType] : null

  return (
    <div ref={shellRef} style={shell}>
      <div ref={innerRef} style={panel} onClick={e => e.stopPropagation()}>
        <div style={caret} />

        {/* Name + type tag */}
        <div style={{ fontSize: 14, fontWeight: 700, letterSpacing: '-0.01em', color: 'var(--text)', lineHeight: 1.35 }}>
          {name}
        </div>
        <div
          style={{ fontSize: 11, fontWeight: 600, margin: '3px 0 0', display: 'flex', alignItems: 'center', gap: 5 }}
        >
          {selectedMeta ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <span
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: selectedMeta.color,
                  flexShrink: 0,
                }}
              />
              <span style={{ color: selectedMeta.color }}>{selectedMeta.label}</span>
            </span>
          ) : (
            <span style={{ color: 'var(--text-faint)' }}>—</span>
          )}
          {category && <span style={{ color: 'var(--text-faint)', fontWeight: 500 }}>{category}</span>}
        </div>

        {address && (
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3, display: 'flex', gap: 4, lineHeight: 1.35 }}>
            <span aria-hidden>📍</span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{address}</span>
          </div>
        )}

        <div style={{ height: 1, background: 'var(--border)', margin: '11px 0 12px' }} />

        {/* Type */}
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
        <BubbleTypeSelector value={selectedType} onChange={val => setSelectedType(val)} />

        {/* Day */}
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

        {/* Actions */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 14 }}>
          <button
            type="button"
            onClick={() => onConfirm(selectedType, selectedDay)}
            style={{
              flex: 1,
              background: 'var(--primary)',
              color: '#fff',
              border: 'none',
              borderRadius: 10,
              padding: 10,
              fontSize: 13.5,
              fontWeight: 700,
              cursor: 'pointer',
              fontFamily: 'var(--font-body)',
              boxShadow: '0 2px 8px color-mix(in srgb, var(--primary) 22%, transparent)',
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
