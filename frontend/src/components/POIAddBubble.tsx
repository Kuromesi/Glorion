import { useRef, useEffect, useState, type CSSProperties } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { TYPE_META, type PointTypeKey } from '../utils/constants'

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

const typeEntries = Object.entries(TYPE_META) as Array<[PointTypeKey, { label: string; icon: string; color: string }]>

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

  useEffect(() => {
    setAbove(y > 140)
  }, [y])

  // Sync when enrichment updates guessedType after mount
  useEffect(() => {
    if (guessedType !== null) setSelectedType(guessedType)
  }, [guessedType])

  // Animate only the INNER element so GSAP's transform doesn't clobber
  // the outer wrapper's positioning translate(-50%, -100%).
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

  // Outer wrapper: owns absolute positioning + translate offset only.
  // No GSAP touches this node, so its transform stays stable across frames.
  const shell: CSSProperties = {
    position: 'absolute',
    left: x,
    top: above ? y - 16 : y + 16,
    transform: `translate(-50%${above ? ', -100%' : ''})`,
    zIndex: 100,
  }

  // Inner panel: visual styling + GSAP entrance animation.
  // Its transform is independent of the wrapper's positioning translate.
  const panel: CSSProperties = {
    width: 250,
    background: '#fff',
    border: '1px solid var(--border)',
    borderRadius: 16,
    boxShadow: '0 20px 44px -16px rgba(43,45,46,0.5)',
    padding: 14,
    position: 'relative',
  }

  const caret: CSSProperties = {
    position: 'absolute',
    left: '50%',
    transform: 'translateX(-50%) rotate(45deg)',
    width: 14,
    height: 14,
    background: '#fff',
    ...(above
      ? { bottom: -7, borderRight: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }
      : { top: -7, borderLeft: '1px solid var(--border)', borderTop: '1px solid var(--border)' }),
  }

  const selectedMeta = selectedType ? TYPE_META[selectedType] : null

  const days = Array.from({ length: Math.max(1, dayCount) }, (_, i) => i + 1)

  return (
    <div style={shell}>
      <div ref={innerRef} style={panel} onClick={e => e.stopPropagation()}>
        <div style={caret} />

        <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em', color: 'var(--ink)' }}>{name}</div>

        <div
          style={{ fontSize: 12, fontWeight: 600, margin: '2px 0 1px', display: 'flex', alignItems: 'center', gap: 6 }}
        >
          {selectedMeta ? (
            <span style={{ color: selectedMeta.color, fontWeight: 700 }}>
              {selectedMeta.icon} {selectedMeta.label}
            </span>
          ) : (
            <span style={{ color: 'var(--smoke)' }}>—</span>
          )}
          {category && <span style={{ color: 'var(--smoke)', fontWeight: 500 }}>{category}</span>}
        </div>

        {address && (
          <div style={{ fontSize: 12, color: 'var(--pencil)', marginBottom: 11, display: 'flex', gap: 5 }}>
            <span aria-hidden>📍</span>
            <span>{address}</span>
          </div>
        )}

        <div
          style={{
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'var(--smoke)',
            marginBottom: 6,
          }}
        >
          类型
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {typeEntries.map(([key, meta]) => {
            const on = selectedType === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedType(key)}
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  border: '1px solid var(--border)',
                  borderRadius: 999,
                  padding: '5px 10px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  background: on ? meta.color : '#fff',
                  color: on ? '#fff' : 'var(--pencil)',
                  borderColor: on ? 'transparent' : 'var(--border)',
                  transition: 'all 0.12s',
                }}
              >
                {meta.icon} {meta.label}
              </button>
            )
          })}
        </div>

        <div
          style={{
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'var(--smoke)',
            marginBottom: 6,
          }}
        >
          所属天
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {days.map(d => {
            const on = selectedDay === d
            return (
              <button
                key={d}
                type="button"
                onClick={() => setSelectedDay(d)}
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  border: '1px solid var(--border)',
                  borderRadius: 999,
                  padding: '5px 10px',
                  cursor: 'pointer',
                  background: on ? 'var(--forest)' : '#fff',
                  color: on ? '#fff' : 'var(--pencil)',
                  borderColor: on ? 'transparent' : 'var(--border)',
                  transition: 'all 0.12s',
                }}
              >
                Day {d}
              </button>
            )
          })}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => onConfirm(selectedType, selectedDay)}
            style={{
              flex: 1,
              background: 'var(--forest)',
              color: '#fff',
              border: 'none',
              borderRadius: 10,
              padding: 10,
              fontSize: 13.5,
              fontWeight: 700,
              cursor: 'pointer',
              fontFamily: 'var(--font-body)',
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
              color: 'var(--pencil)',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              padding: '8px 6px',
            }}
          >
            取消
          </button>
        </div>
      </div>
    </div>
  )
}
