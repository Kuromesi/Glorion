import { useState, useRef, useEffect } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragEndEvent,
} from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import type { PlanPoint, UpdatePointRequest } from '../api/points'
import type { TripPlan } from '../types/api'
import { dayColor } from '../utils/constants'
import { groupByDay } from '../utils/group-by-day'
import DayCard from './drawer/DayCard'

gsap.registerPlugin(useGSAP)

interface Props {
  points: PlanPoint[]
  plan: TripPlan
  onPatchPoint: (id: string, patch: UpdatePointRequest) => void
  onReorder: (orderedIds: string[]) => Promise<void> | void
  onMovePointToDay: (id: string, day: number) => Promise<void> | void
  onAddPhotos: (id: string, files: File[]) => void
  onRemovePhoto: (id: string, index: number) => void
  onDeletePoint: (id: string) => void
  onAddDay: () => void
  onDeleteDay: (dayIndex: number) => void
}

function addDaysLabel(startISO: string | null, offset: number): string | null {
  if (!startISO) return null
  const parts = startISO.split('-')
  if (parts.length !== 3) return null
  const y = Number(parts[0])
  const m = Number(parts[1]) - 1 // JS months are 0-based
  const d = Number(parts[2])
  const date = new Date(y, m, d)
  date.setDate(date.getDate() + offset)
  return `${date.getMonth() + 1}/${date.getDate()}`
}

export default function PlanDrawer({
  points, plan,
  onPatchPoint, onReorder, onMovePointToDay,
  onAddPhotos, onRemovePhoto, onDeletePoint,
  onAddDay, onDeleteDay,
}: Props) {
  const [expanded, setExpanded] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [collapsedDays, setCollapsedDays] = useState<Set<number>>(new Set())
  const listRef = useRef<HTMLDivElement>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  )

  useEffect(() => { setCollapsedDays(new Set()) }, [plan.day_count])

  const days = groupByDay(points, plan.day_count)

  useGSAP(() => {
    if (expanded && listRef.current && listRef.current.children.length > 0) {
      gsap.from(listRef.current.children, {
        y: 16, autoAlpha: 0, stagger: 0.05, duration: 0.25, ease: 'power2.out',
      })
    }
  }, { dependencies: [expanded], scope: listRef })

  const currentDayOf = (pointId: string): number => {
    for (let i = 0; i < days.length; i++) {
      if (days[i].some(p => p.id === pointId)) return i + 1
    }
    return 1
  }

  const handleDragEnd = async (e: DragEndEvent) => {
    const { active, over } = e
    if (!over) return
    const activeId = String(active.id)
    const overId = String(over.id)

    // dropped on an empty day container
    const dayMatch = overId.match(/^day-(\d+)$/)
    if (dayMatch) {
      const targetDay = Number(dayMatch[1])
      if (targetDay !== currentDayOf(activeId)) {
        await onMovePointToDay(activeId, targetDay)
      }
      return
    }

    const flat = days.flat()
    const from = flat.findIndex(p => p.id === activeId)
    const to = flat.findIndex(p => p.id === overId)

    const activeDay = days.findIndex(d => d.some(p => p.id === activeId)) + 1
    const overDay = days.findIndex(d => d.some(p => p.id === overId)) + 1

    // no-op guard
    if (from === to && overDay === activeDay) return
    if (from < 0 || to < 0) return

    const reordered = arrayMove(flat, from, to)

    if (overDay !== activeDay) await onMovePointToDay(activeId, overDay)
    await onReorder(reordered.map(p => p.id))
  }

  const toggleDayCollapse = (dayIndex: number) => {
    setCollapsedDays(prev => {
      const next = new Set(prev)
      if (next.has(dayIndex)) next.delete(dayIndex)
      else next.add(dayIndex)
      return next
    })
  }

  const toggleEdit = (id: string) => {
    setEditingId(prev => prev === id ? null : id)
  }

  // Peek summary
  const peekDots = points.slice(0, 8).map((p, i) => (
    <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      <div style={{
        width: 8, height: 8, borderRadius: '50%',
        background: dayColor(p.day_index),
      }} />
      {i < Math.min(points.length, 8) - 1 && (
        <div style={{ width: 14, height: 2, background: 'var(--border)', borderRadius: 1 }} />
      )}
    </div>
  ))

  const peekNames = points.length > 0
    ? points.map(p => p.name).join(' → ')
    : null

  return (
    <div style={{
      background: 'var(--cream)',
      borderRadius: '24px 24px 0 0',
      marginTop: -16,
      position: 'relative',
      zIndex: 15,
      boxShadow: '0 -8px 30px rgba(0,0,0,0.06)',
      flex: expanded ? '1' : '0 0 auto',
      overflow: expanded ? 'auto' : 'hidden',
      transition: 'flex 0.3s ease',
      display: 'flex',
      flexDirection: 'column',
    }}>
      {/* Grip */}
      <div style={{ width: 36, height: 4, background: '#c4bfb4', borderRadius: 2, margin: '10px auto 0' }} />

      {/* ---- PEEK ---- */}
      {!expanded && (
        <button
          type="button"
          aria-label="展开行程"
          onClick={() => setExpanded(true)}
          style={{
            width: '100%', padding: '14px 20px 18px',
            cursor: 'pointer', border: 'none', background: 'transparent', textAlign: 'left',
          }}
        >
          {points.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'var(--smoke)', padding: '8px 0' }}>
              点击地图添加标点，或搜索地点
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 8 }}>
                {peekDots}
              </div>
              {peekNames && (
                <div style={{
                  fontSize: 13, fontWeight: 700, color: 'var(--ink)',
                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                }}>{peekNames}</div>
              )}
              <div style={{ fontSize: 11, color: 'var(--smoke)', marginTop: 4 }}>
                {plan.day_count} 天 · {points.length} 标点 · ↑ 上滑查看行程
              </div>
            </>
          )}
        </button>
      )}

      {/* ---- EXPANDED ---- */}
      {expanded && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
          {/* Header */}
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '6px 18px 10px', flexShrink: 0,
          }}>
            <span style={{ fontFamily: 'var(--font-display, serif)', fontSize: 18, fontWeight: 700 }}>
              行程
              <small style={{
                fontFamily: 'var(--font-body, sans-serif)',
                fontWeight: 600, fontSize: 11, color: 'var(--smoke)',
                marginLeft: 8, letterSpacing: '0.04em',
              }}>{plan.day_count} 天 · {points.length} 标点</small>
            </span>
            <button
              aria-label="收起行程"
              onClick={() => setExpanded(false)}
              style={{
                fontSize: 12, color: 'var(--pencil)', background: 'none',
                border: 'none', cursor: 'pointer', padding: 6,
              }}
            >收起 ↓</button>
          </div>

          {/* Scrollable day cards */}
          <div ref={listRef} style={{ flex: 1, overflowY: 'auto', padding: '0 14px 20px' }}>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              {days.map((dayPoints, i) => {
                const dayIndex = i + 1
                const dateLabel = addDaysLabel(plan.start_date, i)
                return (
                  <DayCard
                    key={dayIndex}
                    dayIndex={dayIndex}
                    date={dateLabel}
                    points={dayPoints}
                    editingId={editingId}
                    dayCount={plan.day_count}
                    collapsed={collapsedDays.has(dayIndex)}
                    onToggleCollapse={() => toggleDayCollapse(dayIndex)}
                    onDeleteDay={() => onDeleteDay(dayIndex)}
                    onToggleEdit={toggleEdit}
                    onPatch={(pid, patch) => onPatchPoint(pid, patch)}
                    onAddPhotos={(pid, files) => onAddPhotos(pid, files)}
                    onRemovePhoto={(pid, idx) => onRemovePhoto(pid, idx)}
                    onDeletePoint={(pid) => onDeletePoint(pid)}
                  />
                )
              })}
            </DndContext>

            {/* Add day button */}
            <button
              type="button"
              onClick={onAddDay}
              style={{
                width: '100%',
                padding: '14px 0',
                marginTop: 4,
                border: '1.5px dashed var(--border)',
                borderRadius: 14,
                background: 'none',
                color: 'var(--smoke)',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                transition: '0.15s',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'var(--forest)'
                e.currentTarget.style.color = 'var(--forest)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border)'
                e.currentTarget.style.color = 'var(--smoke)'
              }}
            >+ 添加一天</button>
          </div>
        </div>
      )}
    </div>
  )
}
