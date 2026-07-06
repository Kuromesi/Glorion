import PoiRatingTag from '../../PoiRatingTag'
import { formatDistance } from '../../../utils/geo-utils'
import type { PlanCardView } from '../types'

/** Format a minute total as "2.5h" / "45min" for the stats strip. */
function formatDuration(minutes: number): string {
  if (minutes >= 60) {
    const hours = minutes / 60
    return `${hours.toFixed(minutes % 60 === 0 ? 0 : 1)}h`
  }
  return `${minutes}min`
}

/**
 * "登机牌 / boarding-pass" skin: a forest header strip carrying the title and a
 * status chip, segmented tabs, a numbered timeline, a perforated divider, a
 * stats strip, and the adopt action. All colors use semantic tokens so it
 * follows light/dark (and any future color theme) automatically.
 */
export default function BoardingPassPlanCard({ view }: { view: PlanCardView }) {
  const {
    options,
    selectedId,
    option,
    previewing,
    optionAdopted,
    groupLocked,
    meters,
    totalMinutes,
    cityLabel,
    optionLabel,
    onPreview,
    onAdopt,
  } = view

  return (
    <div style={{ display: 'grid', gap: 10, marginTop: 9 }}>
      <div
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 14,
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        {/* Ticket header — title + city, with a status chip on the right */}
        <div
          style={{
            background: 'var(--primary)',
            color: '#fff',
            padding: '11px 14px 10px',
            borderRadius: '13px 13px 0 0',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: 15,
                fontWeight: 700,
                lineHeight: 1.25,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {option.title}
            </div>
            {cityLabel && (
              <div
                style={{
                  fontSize: 8.5,
                  fontWeight: 500,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  opacity: 0.8,
                  marginTop: 2,
                }}
              >
                {cityLabel}
              </div>
            )}
          </div>
          {optionAdopted ? (
            <span
              style={{
                flexShrink: 0,
                borderRadius: 999,
                padding: '3px 8px',
                fontSize: 10,
                fontWeight: 800,
                color: 'var(--primary)',
                background: 'rgba(255,255,255,0.92)',
              }}
            >
              ✓ 已采用
            </span>
          ) : previewing ? (
            <span
              style={{
                flexShrink: 0,
                borderRadius: 999,
                padding: '3px 8px',
                fontSize: 10,
                fontWeight: 800,
                color: '#fff',
                background: 'var(--accent)',
              }}
            >
              地图预览中
            </span>
          ) : (
            <span
              style={{
                flexShrink: 0,
                borderRadius: 999,
                padding: '3px 8px',
                fontSize: 10,
                fontWeight: 700,
                color: '#fff',
                background: 'rgba(255,255,255,0.18)',
              }}
            >
              {option.points.length} 站
            </span>
          )}
        </div>

        {/* Segmented tabs — switching previews that option on the map */}
        <div
          style={{
            display: 'flex',
            gap: 4,
            padding: 4,
            margin: '10px 12px 0',
            background: 'var(--text-05)',
            borderRadius: 12,
          }}
        >
          {options.map((opt, idx) => {
            const active = opt.id === selectedId
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onPreview(opt)}
                style={{
                  flex: 1,
                  minHeight: 34,
                  border: 'none',
                  borderRadius: 9,
                  background: active ? 'var(--primary)' : 'transparent',
                  color: active ? '#fff' : 'var(--text-muted)',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: active ? '0 4px 12px var(--primary-20)' : 'none',
                  transition: 'background .16s, color .16s',
                }}
              >
                {optionLabel(idx)}
              </button>
            )
          })}
        </div>

        {/* Body */}
        <div style={{ padding: '11px 14px 14px' }}>
          {option.summary && (
            <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-muted)', marginBottom: 11 }}>
              {option.summary}
            </div>
          )}

          {/* Numbered timeline of stops */}
          <div style={{ position: 'relative', marginBottom: 12 }}>
            {option.points.length > 1 && (
              <div
                style={{
                  position: 'absolute',
                  left: 10,
                  top: 11,
                  bottom: 11,
                  width: 2,
                  background: 'var(--primary-20)',
                  transformOrigin: 'top',
                  animation: 'planLineGrow .8s .2s var(--ease-out) both',
                }}
              />
            )}
            {option.points.map((point, pointIndex) => (
              <div
                key={`${option.id}-${pointIndex}-${point.name}`}
                style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  minHeight: 22,
                  paddingBottom: pointIndex === option.points.length - 1 ? 0 : 10,
                  animation: `planStopIn .45s ${(0.2 + pointIndex * 0.08).toFixed(2)}s var(--ease-spring) both`,
                }}
              >
                <span
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 7,
                    flexShrink: 0,
                    background: 'var(--primary)',
                    color: '#fff',
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: 11,
                    fontWeight: 800,
                    boxShadow: '0 0 0 3px var(--surface)',
                    zIndex: 1,
                  }}
                >
                  {pointIndex + 1}
                </span>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)', flex: 1, minWidth: 0 }}>
                  {point.name}
                </span>
                <PoiRatingTag poiId={point.amap_poi_id} />
              </div>
            ))}
          </div>

          {/* Perforated divider — the boarding-pass "tear" line */}
          <div
            style={{
              position: 'relative',
              height: 0,
              borderTop: '2px dashed var(--border)',
              margin: '2px 0 12px',
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: -7,
                left: -21,
                width: 14,
                height: 14,
                borderRadius: '50%',
                background: 'var(--surface)',
                border: '1px solid var(--border)',
              }}
            />
            <span
              style={{
                position: 'absolute',
                top: -7,
                right: -21,
                width: 14,
                height: 14,
                borderRadius: '50%',
                background: 'var(--surface)',
                border: '1px solid var(--border)',
              }}
            />
          </div>

          {/* Stats strip — point count, walking distance, and (when known) duration */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <div style={{ flex: 1, textAlign: 'center', background: 'var(--bg)', borderRadius: 10, padding: '7px 4px' }}>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: 14, fontWeight: 800, color: 'var(--text)' }}>
                {option.points.length}
              </div>
              <div style={{ fontSize: 9, color: 'var(--text-muted)', marginTop: 1 }}>点位</div>
            </div>
            {option.points.length > 1 && (
              <div style={{ flex: 1, textAlign: 'center', background: 'var(--bg)', borderRadius: 10, padding: '7px 4px' }}>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 14, fontWeight: 800, color: 'var(--text)' }}>
                  {formatDistance(meters)}
                </div>
                <div style={{ fontSize: 9, color: 'var(--text-muted)', marginTop: 1 }}>步行距离</div>
              </div>
            )}
            {totalMinutes > 0 && (
              <div style={{ flex: 1, textAlign: 'center', background: 'var(--bg)', borderRadius: 10, padding: '7px 4px' }}>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 14, fontWeight: 800, color: 'var(--text)' }}>
                  {formatDuration(totalMinutes)}
                </div>
                <div style={{ fontSize: 9, color: 'var(--text-muted)', marginTop: 1 }}>预计用时</div>
              </div>
            )}
          </div>

          {/* Adopt action */}
          <button
            type="button"
            disabled={groupLocked}
            onClick={() => {
              if (!groupLocked) onAdopt(option)
            }}
            style={{
              width: '100%',
              minHeight: 44,
              border: 'none',
              borderRadius: 11,
              background: optionAdopted ? 'var(--primary-10)' : groupLocked ? 'var(--text-05)' : 'var(--primary)',
              color: optionAdopted ? 'var(--primary)' : groupLocked ? 'var(--text-muted)' : '#fff',
              fontSize: 12.5,
              fontWeight: 800,
              cursor: groupLocked ? 'default' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              boxShadow: optionAdopted || groupLocked ? 'none' : '0 6px 16px var(--primary-20)',
            }}
          >
            {optionAdopted
              ? `✓ 已采用 · ${option.points.length} 个点已写入`
              : groupLocked
                ? '本组方案已锁定'
                : `✦ 采用整套 · 写入 ${option.points.length} 个点`}
          </button>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', textAlign: 'center', marginTop: 7 }}>
            {groupLocked
              ? '已采用本组方案；如需更换请先删除已写入的点位'
              : '切换标签可在地图逐个预览；采用后写入行程'}
          </div>
        </div>
      </div>
    </div>
  )
}
