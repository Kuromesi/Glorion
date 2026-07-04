import { usePoiDetail } from '../hooks/use-poi-detail'

/** 有 poi_id 且评分存在才显示；否则渲染 null（不占位、不闪） */
export default function PoiRatingTag({ poiId }: { poiId: string | null | undefined }) {
  const { detail } = usePoiDetail(poiId ?? null)
  if (detail?.rating == null) return null
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 3,
        background: 'rgba(232,161,60,0.12)',
        padding: '2px 7px',
        borderRadius: 99,
        flexShrink: 0,
      }}
    >
      <span style={{ fontSize: 9, color: '#E8A13C' }}>★</span>
      <span style={{ fontSize: 10, fontWeight: 800, color: '#E8A13C' }}>{detail.rating.toFixed(1)}</span>
    </span>
  )
}
