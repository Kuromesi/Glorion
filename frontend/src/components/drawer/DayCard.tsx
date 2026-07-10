import { type CSSProperties } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type { PlanPoint } from '../../api/points'
import type { OnlineUser } from '../../hooks/use-collab'
import { dayColor } from '../../utils/constants'
import PointRow from './PointRow'
import PointEditor from './PointEditor'

interface Props {
  dayIndex: number // 1-based
  date?: string | null
  points: PlanPoint[]
  editingId: string | null
  dayCount: number
  collapsed: boolean
  /** Peers connected to the room (already excludes the current user). */
  usersOnline: OnlineUser[]
  onToggleCollapse: () => void
  onDeleteDay: () => void
  onToggleEdit: (id: string) => void
  onPatch: (id: string, patch: { name?: string; point_type?: string; day_index?: number; note?: string }) => void
  onAddPhotos: (id: string, files: File[]) => void
  onRemovePhoto: (id: string, index: number) => void
  onDeletePoint: (id: string) => void
  /** Broadcast this client's focus when a row is hovered. */
  setFocus: (pointId: string | null) => void
}

const cardStyle: CSSProperties = {
  margin: '0 0 10px',
  borderRadius: 16,
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  overflow: 'hidden',
}

const headStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 9,
  padding: '11px 12px',
  cursor: 'pointer',
  userSelect: 'none',
}

const bodyStyle: CSSProperties = {
  padding: '2px 8px 4px',
  minHeight: 14,
}

const emptyHintStyle: CSSProperties = {
  margin: '4px 6px 10px',
  padding: 14,
  border: '1.5px dashed var(--border)',
  borderRadius: 12,
  textAlign: 'center',
  fontSize: 12,
  color: 'var(--text-faint)',
}

export default function DayCard({
  dayIndex,
  date,
  points,
  editingId,
  dayCount,
  collapsed,
  usersOnline,
  onToggleCollapse,
  onDeleteDay,
  onToggleEdit,
  onPatch,
  onAddPhotos,
  onRemovePhoto,
  onDeletePoint,
  setFocus,
}: Props) {
  const dc = dayColor(dayIndex)
  const droppableId = `day-${dayIndex}`
  const { setNodeRef: setDropRef } = useDroppable({ id: droppableId })

  const handleHeaderClick = (e: React.MouseEvent) => {
    // don't collapse when clicking the delete-day button
    if ((e.target as HTMLElement).closest('[data-day-menu]')) return
    onToggleCollapse()
  }

  const handleDeleteDay = (e: React.MouseEvent) => {
    e.stopPropagation()
    onDeleteDay()
  }

  return (
    <div style={cardStyle}>
      {/* ---- header ---- */}
      <div style={headStyle} onClick={handleHeaderClick}>
        <span
          style={{
            width: 14,
            height: 14,
            borderRadius: '50%',
            flexShrink: 0,
            background: dc,
            boxShadow: '0 0 0 3px rgba(0,0,0,0.04)',
          }}
        />
        <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>Day {dayIndex}</span>
        {date && <span style={{ fontSize: 11, color: 'var(--text-faint)', fontWeight: 500 }}>{date}</span>}
        <span
          style={{
            marginLeft: 'auto',
            fontSize: 11,
            color: 'var(--text-muted)',
            display: 'flex',
            gap: 8,
            alignItems: 'center',
          }}
        >
          <span>{points.length} 标点</span>
          <span
            style={{
              transition: 'transform 0.2s',
              color: 'var(--text-faint)',
              fontSize: 12,
              transform: collapsed ? 'rotate(-90deg)' : 'none',
            }}
          >
            ▾
          </span>
        </span>
        <button
          type="button"
          data-day-menu
          aria-label={`删除第 ${dayIndex} 天`}
          title="删除本天（标点并入上一天）"
          style={{
            border: 'none',
            background: 'none',
            cursor: 'pointer',
            color: 'var(--text-faint)',
            minWidth: 40,
            minHeight: 40,
            display: 'grid',
            placeItems: 'center',
            padding: 0,
          }}
          onClick={handleDeleteDay}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--text-faint)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          </svg>
        </button>
      </div>

      {/* ---- body (hidden when collapsed) ---- */}
      {!collapsed && (
        <div ref={setDropRef} style={bodyStyle}>
          {points.length === 0 ? (
            <div style={emptyHintStyle}>把标点拖到这里，或去地图添加</div>
          ) : (
            <SortableContext items={points.map(p => p.id)} strategy={verticalListSortingStrategy}>
              {points.map(pt => (
                <div key={pt.id}>
                  <PointRow
                    point={pt}
                    editing={editingId === pt.id}
                    onToggle={() => onToggleEdit(pt.id)}
                    focusUser={usersOnline.find(u => u.focus === pt.id) ?? null}
                    setFocus={setFocus}
                  />
                  {editingId === pt.id && (
                    <PointEditor
                      point={pt}
                      dayCount={dayCount}
                      onPatch={patch => onPatch(pt.id, patch)}
                      onAddPhotos={files => onAddPhotos(pt.id, files)}
                      onRemovePhoto={idx => onRemovePhoto(pt.id, idx)}
                      onDelete={() => onDeletePoint(pt.id)}
                      onDone={() => onToggleEdit(pt.id)}
                    />
                  )}
                </div>
              ))}
            </SortableContext>
          )}
        </div>
      )}
    </div>
  )
}
