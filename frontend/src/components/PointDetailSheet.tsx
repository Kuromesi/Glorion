import { useState } from 'react'
import type { PlanPoint } from '../api/points'
import { usePoiDetail } from '../hooks/use-poi-detail'
import { copyToClipboard } from '../utils/clipboard'

interface Props {
  point: PlanPoint
  onClose: () => void
}

export default function PointDetailSheet({ point, onClose }: Props) {
  const { detail, loading } = usePoiDetail(point.amap_poi_id)
  const [lightbox, setLightbox] = useState<string | null>(null)

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
      }}
    >
      <div
        onClick={onClose}
        className="scrim-in"
        style={{ position: 'absolute', inset: 0, background: 'color-mix(in srgb, var(--surface-dark) 28%, transparent)' }}
      />
      <div
        className="sheet-up"
        style={{
          position: 'relative',
          background: 'var(--surface)',
          borderRadius: 'var(--radius-sheet) var(--radius-sheet) 0 0',
          boxShadow: '0 -12px 34px rgba(43,45,46,0.24)',
          padding: '8px 15px 16px',
          maxHeight: '88%',
          overflowY: 'auto',
        }}
      >
        <div style={{ width: 36, height: 4, background: 'var(--text-faint)', borderRadius: 2, margin: '2px auto 12px' }} />

        {detail?.photos && detail.photos.length > 0 && (
          <div style={{ display: 'flex', gap: 6, marginBottom: 12, overflowX: 'auto' }}>
            {detail.photos.slice(0, 8).map((url, i) => (
              <img
                key={i}
                src={url}
                alt=""
                onClick={() => setLightbox(url)}
                style={{
                  height: 82,
                  minWidth: 96,
                  objectFit: 'cover',
                  borderRadius: 12,
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              />
            ))}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 18, fontWeight: 800, flex: 1, minWidth: 0 }}>
            {point.name}
          </div>
          {detail?.type_name && (
            <span
              style={{
                flexShrink: 0,
                fontSize: 10,
                fontWeight: 800,
                color: 'var(--accent)',
                background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
                padding: '3px 9px',
                borderRadius: 99,
              }}
            >
              {detail.type_name.split(';')[0]}
            </span>
          )}
        </div>

        {(detail?.rating != null || detail?.cost != null) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            {detail?.rating != null && (
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
                <span style={{ fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 900, color: '#E8A13C' }}>
                  {detail.rating.toFixed(1)}
                </span>
                <span style={{ color: '#E8A13C', fontSize: 12 }}>★</span>
              </div>
            )}
            {detail?.cost != null && (
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>人均</span>
                <span
                  style={{ fontFamily: 'var(--font-display)', fontSize: 18, fontWeight: 900, color: 'var(--primary)' }}
                >
                  ¥{detail.cost}
                </span>
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'grid', gap: 9, marginBottom: 14 }}>
          {(detail?.address || point.address) && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5 }}>
              <span style={{ width: 18, textAlign: 'center' }}>📍</span>
              <span style={{ flex: 1 }}>{detail?.address || point.address}</span>
              <button
                onClick={() => void copyToClipboard(detail?.address || point.address || '')}
                style={{
                  border: 'none',
                  background: 'none',
                  fontSize: 11,
                  color: 'var(--primary)',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                复制
              </button>
            </div>
          )}
          {detail?.tel && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5 }}>
              <span style={{ width: 18, textAlign: 'center' }}>📞</span>
              <span style={{ flex: 1 }}>{detail.tel}</span>
              <a
                href={`tel:${detail.tel.split(';')[0]}`}
                style={{ fontSize: 11, color: 'var(--primary)', fontWeight: 700 }}
              >
                呼叫
              </a>
            </div>
          )}
          {detail?.open_time && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5 }}>
              <span style={{ width: 18, textAlign: 'center' }}>🕘</span>
              <span style={{ flex: 1 }}>{detail.open_time}</span>
            </div>
          )}
          {loading && !detail && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>加载详情…</div>}
        </div>
      </div>

      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(0,0,0,0.85)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 70,
          }}
        >
          <img src={lightbox} alt="" style={{ maxWidth: '92%', maxHeight: '82%', borderRadius: 12 }} />
        </div>
      )}
    </div>
  )
}
