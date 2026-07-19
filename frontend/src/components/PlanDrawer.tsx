import { useState, useEffect } from 'react'
import { DndContext, PointerSensor, useSensor, useSensors, closestCenter, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import type { PlanPoint, UpdatePointRequest } from '../api/points'
import type { TripPlan } from '../types/api'
import type { OnlineUser } from '../hooks/use-collab'
import { groupByDay } from '../utils/group-by-day'
import DayCard from './drawer/DayCard'

interface Props {
  points: PlanPoint[]
  plan: TripPlan
  /** Peers connected to the room (already excludes the current user). */
  usersOnline: OnlineUser[]
  onPatchPoint: (id: string, patch: UpdatePointRequest) => void
  onReorder: (orderedIds: string[]) => Promise<void> | void
  onMovePointToDay: (id: string, day: number) => Promise<void> | void
  onAddPhotos: (id: string, files: File[]) => void
  onRemovePhoto: (id: string, index: number) => void
  onDeletePoint: (id: string) => void
  onAddDay: () => void
  onDeleteDay: (dayIndex: number) => void
  /** Broadcast this client's focus when a point row is hovered. */
  setFocus: (pointId: string | null) => void
  forceExpanded?: boolean
  /**
   * 'sheet' (default): bottom-sheet with a peek bar / expand-collapse (mobile
   * workspace + legacy). 'rail': always-expanded, chrome-free panel that fills a
   * desktop side rail.
   */
  variant?: 'sheet' | 'rail'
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
  points,
  plan,
  usersOnline,
  onPatchPoint,
  onReorder,
  onMovePointToDay,
  onAddPhotos,
  onRemovePhoto,
  onDeletePoint,
  onAddDay,
  onDeleteDay,
  setFocus,
  forceExpanded = false,
  variant = 'sheet',
}: Props) {
  const isRail = variant === 'rail'
  const [expanded, setExpanded] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [collapsedDays, setCollapsedDays] = useState<Set<number>>(new Set())

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  useEffect(() => {
    setCollapsedDays(new Set())
  }, [plan.day_count])

  const days = groupByDay(points, plan.day_count)
  // Rail variant is a persistent side panel: always expanded, no peek/collapse.
  const isExpanded = forceExpanded || expanded || isRail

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
    setEditingId(prev => (prev === id ? null : id))
  }

  return (
    <div
      className={`plan-drawer${forceExpanded ? ' plan-drawer--workspace' : ''}${isRail ? ' plan-drawer--rail' : ''}`}
      style={
        isRail
          ? {
              // Desktop rail: fill the pane, no bottom-sheet chrome. Transparent
              // so the rail's frosted-glass card shows through.
              background: 'transparent',
              flex: 1,
              minHeight: 0,
              height: '100%',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }
          : {
              background: 'var(--surface)',
              borderRadius: '24px 24px 0 0',
              marginTop: -16,
              position: 'relative',
              zIndex: 15,
              boxShadow: '0 -8px 30px rgba(0,0,0,0.06)',
              flex: isExpanded ? '0 1 auto' : '0 0 auto',
              // Animate max-height (the real size driver) between two concrete values so the
              // peek→expanded change grows smoothly. The old `flex` transition barely moved
              // (basis was `auto` in both states) so the height jumped abruptly; and a bare
              // `ease` isn't a design token. 140px comfortably clears the single-line peek.
              maxHeight: isExpanded ? '62vh' : '140px',
              overflow: isExpanded ? 'auto' : 'hidden',
              transition: 'max-height 0.32s var(--ease-out)',
              display: 'flex',
              flexDirection: 'column',
            }
      }
    >
      {/* Grip — bottom-sheet affordance only; the rail has no drag handle. */}
      {!isRail && (
        <div style={{ width: 36, height: 4, background: 'var(--text-faint)', borderRadius: 2, margin: '10px auto 0' }} />
      )}

      {/* ---- PEEK ---- */}
      {!isExpanded && (
        <button
          type="button"
          aria-label="展开行程"
          onClick={() => setExpanded(true)}
          style={{
            width: '100%',
            padding: '14px 20px 18px',
            cursor: 'pointer',
            border: 'none',
            background: 'transparent',
            textAlign: 'left',
          }}
        >
          {points.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'var(--text-faint)', padding: '8px 0' }}>
              点击地图添加标点，或搜索地点
            </div>
          ) : (
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
              {plan.day_count} 天 · {points.length} 标点
              <span style={{ color: 'var(--text-faint)', fontWeight: 400 }}> · 点击展开</span>
            </div>
          )}
        </button>
      )}

      {/* ---- EXPANDED ---- */}
      {isExpanded && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
          {/* Header */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '6px 18px 10px',
              flexShrink: 0,
            }}
          >
            <span style={{ fontFamily: 'var(--font-display, serif)', fontSize: 18, fontWeight: 700 }}>
              行程
              <small
                style={{
                  fontFamily: 'var(--font-body, sans-serif)',
                  fontWeight: 600,
                  fontSize: 11,
                  color: 'var(--text-faint)',
                  marginLeft: 8,
                  letterSpacing: '0.04em',
                }}
              >
                {plan.day_count} 天 · {points.length} 标点
              </small>
            </span>
            {!forceExpanded && !isRail && (
              <button
                aria-label="收起行程"
                onClick={() => setExpanded(false)}
                style={{
                  fontSize: 12,
                  color: 'var(--text-muted)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: 6,
                }}
              >
                收起 ↓
              </button>
            )}
          </div>

          {/* Scrollable day cards */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '0 14px 20px', animation: 'drawerListIn 0.28s ease' }}>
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
                    usersOnline={usersOnline}
                    setFocus={setFocus}
                    onToggleCollapse={() => toggleDayCollapse(dayIndex)}
                    onDeleteDay={() => onDeleteDay(dayIndex)}
                    onToggleEdit={toggleEdit}
                    onPatch={(pid, patch) => onPatchPoint(pid, patch)}
                    onAddPhotos={(pid, files) => onAddPhotos(pid, files)}
                    onRemovePhoto={(pid, idx) => onRemovePhoto(pid, idx)}
                    onDeletePoint={pid => onDeletePoint(pid)}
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
                color: 'var(--text-faint)',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                transition: '0.15s',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.borderColor = 'var(--primary)'
                e.currentTarget.style.color = 'var(--primary)'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.borderColor = 'var(--border)'
                e.currentTarget.style.color = 'var(--text-faint)'
              }}
            >
              + 添加一天
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
