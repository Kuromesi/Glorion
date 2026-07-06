import { useRef, type CSSProperties } from 'react'
import { photoSrc } from '../../utils/media'

interface Props {
  photos: string[]
  onAdd: (files: File[]) => void
  onRemove: (index: number) => void
}

const thumbStyle: CSSProperties = {
  position: 'relative',
  width: 60,
  height: 60,
  borderRadius: 10,
  backgroundSize: 'cover',
  backgroundPosition: 'center',
  boxShadow: '0 2px 6px -2px rgba(43,45,46,0.35)',
  border: '2px solid var(--surface)',
  flexShrink: 0,
}

const rmStyle: CSSProperties = {
  position: 'absolute',
  top: -6,
  right: -6,
  width: 26,
  height: 26,
  borderRadius: '50%',
  background: 'var(--text)',
  color: 'var(--surface)',
  border: '2px solid var(--surface)',
  fontSize: 13,
  lineHeight: 1,
  cursor: 'pointer',
  display: 'grid',
  placeItems: 'center',
  padding: 0,
}

const addStyle: CSSProperties = {
  width: 60,
  height: 60,
  borderRadius: 10,
  border: '1.5px dashed var(--text-faint)',
  background: 'none',
  color: 'var(--text-faint)',
  fontSize: 22,
  cursor: 'pointer',
  display: 'grid',
  placeItems: 'center',
  transition: '0.15s',
  flexShrink: 0,
  padding: 0,
}

export default function PhotoField({ photos, onAdd, onRemove }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    if (files.length > 0) onAdd(files)
    // reset so same file can be re-selected
    e.target.value = ''
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {photos.map((url, i) => (
        <div key={url + '-' + i} style={{ ...thumbStyle, backgroundImage: `url(${photoSrc(url)})` }}>
          <button
            type="button"
            aria-label={`删除照片 ${i + 1}`}
            style={rmStyle}
            onClick={e => {
              e.stopPropagation()
              onRemove(i)
            }}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        title="上传照片（可多张）"
        style={addStyle}
        onMouseEnter={e => {
          e.currentTarget.style.borderColor = 'var(--primary)'
          e.currentTarget.style.color = 'var(--primary)'
          e.currentTarget.style.background = 'color-mix(in srgb, var(--primary) 3%, transparent)'
        }}
        onMouseLeave={e => {
          e.currentTarget.style.borderColor = 'var(--text-faint)'
          e.currentTarget.style.color = 'var(--text-faint)'
          e.currentTarget.style.background = 'none'
        }}
        onClick={() => inputRef.current?.click()}
      >
        ＋
      </button>
      <input ref={inputRef} type="file" multiple accept="image/*" style={{ display: 'none' }} onChange={handleChange} />
    </div>
  )
}
