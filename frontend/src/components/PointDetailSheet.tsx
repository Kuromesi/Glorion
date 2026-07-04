import { useState } from 'react'
import type { PlanPoint } from '../api/points'
import { usePoiDetail } from '../hooks/use-poi-detail'
import { POINT_TYPES } from '../utils/constants'
import Dropdown from './Dropdown'

interface Props {
  point: PlanPoint
  pointType: string | null
  onSetPointType: (pointId: string, typeKey: string | null) => void
  onStartConnect: (pointId: string) => void
  onDeletePoint: (pointId: string) => void
  onClose: () => void
}

export default function PointDetailSheet({
  point,
  pointType,
  onSetPointType,
  onStartConnect,
  onDeletePoint,
  onClose,
}: Props) {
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
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(43,45,46,0.28)' }} />
      <div
        style={{
          position: 'relative',
          background: 'var(--cream)',
          borderRadius: '22px 22px 0 0',
          boxShadow: '0 -12px 34px rgba(43,45,46,0.24)',
          padding: '8px 15px 16px',
          maxHeight: '88%',
          overflowY: 'auto',
        }}
      >
        <div style={{ width: 36, height: 4, background: '#c4bfb4', borderRadius: 2, margin: '2px auto 12px' }} />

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
                color: 'var(--coral)',
                background: 'rgba(232,111,90,0.12)',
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
                <span style={{ fontSize: 11, color: 'var(--pencil)' }}>人均</span>
                <span
                  style={{ fontFamily: 'var(--font-display)', fontSize: 18, fontWeight: 900, color: 'var(--forest)' }}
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
                onClick={() => navigator.clipboard?.writeText(detail?.address || point.address || '')}
                style={{
                  border: 'none',
                  background: 'none',
                  fontSize: 11,
                  color: 'var(--forest)',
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
                style={{ fontSize: 11, color: 'var(--forest)', fontWeight: 700 }}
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
          {loading && !detail && <div style={{ fontSize: 11, color: 'var(--pencil)' }}>加载详情…</div>}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
          <div style={{ flex: 1 }}>
            <Dropdown value={pointType} options={POINT_TYPES} onChange={val => onSetPointType(point.id, val)} />
          </div>
          <button
            onClick={() => {
              onStartConnect(point.id)
              onClose()
            }}
            style={{
              flex: 1,
              minHeight: 42,
              border: '1.5px solid var(--border)',
              borderRadius: 12,
              background: '#fff',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            🔗 连接
          </button>
          <button
            onClick={() => {
              onDeletePoint(point.id)
              onClose()
            }}
            style={{
              flex: 1,
              minHeight: 42,
              border: '1.5px solid rgba(232,111,90,0.4)',
              borderRadius: 12,
              background: 'rgba(232,111,90,0.06)',
              color: 'var(--coral)',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            🗑 删除
          </button>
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
