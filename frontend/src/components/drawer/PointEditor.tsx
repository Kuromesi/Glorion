import { useState, type CSSProperties } from 'react'
import type { PlanPoint } from '../../api/points'
import { TYPE_META, dayColor } from '../../utils/constants'
import PhotoField from './PhotoField'

interface Props {
  point: PlanPoint
  dayCount: number
  onPatch: (patch: { name?: string; point_type?: string; day_index?: number; note?: string }) => void
  onAddPhotos: (files: File[]) => void
  onRemovePhoto: (index: number) => void
  onDelete: () => void
  onDone: () => void
}

/* ---- in-file helpers pulled from prototype .fld / .txt / .chips / .chipx ---- */

const inputStyle: CSSProperties = {
  width: '100%',
  fontFamily: 'var(--font-body)',
  fontSize: 13.5,
  color: 'var(--ink)',
  border: '1px solid var(--border)',
  borderRadius: 9,
  padding: '8px 10px',
  background: '#fff',
  outline: 'none',
  boxSizing: 'border-box',
}

const chipsWrap: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
}

function chip(on: boolean, color: string): CSSProperties {
  return {
    fontSize: 12,
    fontWeight: 600,
    border: on ? '1px solid transparent' : '1px solid var(--border)',
    background: on ? color : '#fff',
    color: on ? '#fff' : 'var(--pencil)',
    borderRadius: 999,
    padding: '5px 11px',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    transition: '0.15s',
  }
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={{
        display: 'block',
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color: 'var(--smoke)',
        marginBottom: 6,
      }}>{label}</label>
      {children}
    </div>
  )
}

export default function PointEditor({
  point, dayCount, onPatch, onAddPhotos, onRemovePhoto, onDelete, onDone,
}: Props) {
  // local drafts so we only commit onBlur when changed
  const [nameDraft, setNameDraft] = useState(point.name)
  const [noteDraft, setNoteDraft] = useState(point.note ?? '')

  const handleNameBlur = () => {
    if (nameDraft !== point.name) onPatch({ name: nameDraft })
  }

  const handleNoteBlur = () => {
    const cur = point.note ?? ''
    if (noteDraft !== cur) onPatch({ note: noteDraft })
  }

  const typeEntries = Object.entries(TYPE_META) as [string, { label: string; icon: string; color: string }][]

  return (
    <div style={{
      padding: '4px 12px 14px 46px',
      animation: 'drawerEditorDrop 0.22s ease',
    }}>
      {/* inject keyframes once per editor mount — scoped to this component's inline needs */}
      <style>{`@keyframes drawerEditorDrop{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}`}</style>

      <Field label="名称">
        <input
          className="txt"
          style={inputStyle}
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={handleNameBlur}
          onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--forest)' }}
          onBlurCapture={(e) => { e.currentTarget.style.borderColor = 'var(--border)' }}
        />
      </Field>

      <Field label="类型">
        <div style={chipsWrap}>
          {typeEntries.map(([key, meta]) => {
            const on = point.point_type === key
            return (
              <button
                key={key}
                type="button"
                style={chip(on, meta.color)}
                onClick={() => onPatch({ point_type: key })}
              >{meta.icon} {meta.label}</button>
            )
          })}
        </div>
      </Field>

      <Field label="所属天">
        <div style={chipsWrap}>
          {Array.from({ length: dayCount }, (_, i) => {
            const d = i + 1
            const on = point.day_index === d
            return (
              <button
                key={d}
                type="button"
                style={chip(on, dayColor(d))}
                onClick={() => onPatch({ day_index: d })}
              >Day {d}</button>
            )
          })}
        </div>
      </Field>

      <Field label="照片">
        <PhotoField
          photos={point.photos}
          onAdd={onAddPhotos}
          onRemove={onRemovePhoto}
        />
      </Field>

      <Field label="备注">
        <textarea
          className="txt"
          style={{ ...inputStyle, resize: 'none', minHeight: 52 }}
          placeholder="加点想法…"
          value={noteDraft}
          onChange={(e) => setNoteDraft(e.target.value)}
          onBlur={handleNoteBlur}
          onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--forest)' }}
          onBlurCapture={(e) => { e.currentTarget.style.borderColor = 'var(--border)' }}
        />
      </Field>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
        <button
          type="button"
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: 'var(--coral)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '6px 4px',
          }}
          onClick={onDelete}
        >删除标点</button>
        <button
          type="button"
          style={{
            fontSize: 12,
            fontWeight: 700,
            color: '#fff',
            background: 'var(--forest)',
            border: 'none',
            borderRadius: 8,
            padding: '7px 16px',
            cursor: 'pointer',
          }}
          onClick={onDone}
        >完成</button>
      </div>
    </div>
  )
}
