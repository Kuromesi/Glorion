import { type CSSProperties } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { PlanPoint } from '../../api/points'
import { typeMeta, TYPE_UNSET } from '../../utils/constants'
import PoiRatingTag from '../PoiRatingTag'

interface Props {
  point: PlanPoint
  editing: boolean
  onToggle: () => void
}

export default function PointRow({ point, editing, onToggle }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: point.id })

  const meta = typeMeta(point.point_type)
  const color = meta?.color ?? TYPE_UNSET.color
  const icon = meta?.icon ?? TYPE_UNSET.icon
  const label = meta?.label ?? ''

  const rootStyle: CSSProperties = {
    borderRadius: 12,
    background: editing ? 'color-mix(in srgb, var(--primary) 3.5%, transparent)' : 'transparent',
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  }

  const rowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '9px 6px',
  }

  const dragStyle: CSSProperties = {
    cursor: 'grab',
    color: 'var(--text-faint)',
    fontSize: 15,
    flexShrink: 0,
    touchAction: 'none',
    padding: '8px 10px',
  }

  const glyphStyle: CSSProperties = {
    width: 30,
    height: 30,
    borderRadius: 9,
    flexShrink: 0,
    display: 'grid',
    placeItems: 'center',
    fontSize: 15,
    border: '2px solid var(--surface)',
    boxShadow: `0 3px 8px -2px ${color}55, 0 0 0 2px var(--surface) inset`,
    background: `${color}1f`,
    color,
  }

  const chevronStyle: CSSProperties = {
    color: 'var(--text-faint)',
    fontSize: 13,
    transition: 'transform 0.2s',
    transform: editing ? 'rotate(90deg)' : 'none',
    flexShrink: 0,
  }

  return (
    <div ref={setNodeRef} style={rootStyle} {...attributes}>
      <div style={rowStyle}>
        {/* drag handle — spread listeners here only, NOT on the row body */}
        <span style={dragStyle} {...listeners}>
          ⠿
        </span>

        <span style={glyphStyle}>{icon}</span>

        {/* clickable row body (button for a11y) */}
        <button
          type="button"
          onClick={onToggle}
          style={{
            flex: 1,
            minWidth: 0,
            background: 'none',
            border: 'none',
            padding: 0,
            cursor: 'pointer',
            textAlign: 'left',
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
          }}
        >
          <span
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: 'var(--text)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {point.name}
          </span>
          <span
            style={{
              fontSize: 11,
              color: 'var(--text-muted)',
              display: 'flex',
              gap: 8,
            }}
          >
            {label && <span style={{ fontWeight: 600, color }}>{label}</span>}
            {point.photos.length > 0 && <span>📷 {point.photos.length}</span>}
            {point.amap_poi_id && <PoiRatingTag poiId={point.amap_poi_id} />}
          </span>
        </button>

        <span style={chevronStyle}>›</span>
      </div>
    </div>
  )
}
