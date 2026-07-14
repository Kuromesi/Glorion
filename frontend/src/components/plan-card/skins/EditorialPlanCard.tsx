import PoiRatingTag from '../../PoiRatingTag'
import { formatDistance } from '../../../utils/geo-utils'
import type { PlanCardView } from '../types'

const PREVIEW_LIMIT = 4

function formatDuration(minutes: number): string {
  if (minutes <= 0) return '未估算'
  if (minutes < 60) return `${minutes} 分钟`
  const hours = minutes / 60
  return `${hours.toFixed(minutes % 60 === 0 ? 0 : 1)} 小时`
}

export default function EditorialPlanCard({ view }: { view: PlanCardView }) {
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
    onInspect,
  } = view
  const previewPoints = option.points.slice(0, PREVIEW_LIMIT)

  return (
    <section className="ai-plan-card" aria-label="候选行程方案">
      <div className="ai-plan-card__tabs" role="tablist" aria-label="切换候选方案">
        {options.map((candidate, index) => {
          const active = candidate.id === selectedId
          return (
            <button
              key={candidate.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={active ? 'ai-plan-card__tab ai-plan-card__tab--active' : 'ai-plan-card__tab'}
              onClick={() => onPreview(candidate)}
            >
              <span>{optionLabel(index)}</span>
              <strong>{candidate.title}</strong>
            </button>
          )
        })}
      </div>

      <div className="ai-plan-card__body">
        <div className="ai-plan-card__heading">
          <div>
            <h3>{option.title}</h3>
            <p>
              {cityLabel ? `${cityLabel} · ` : ''}
              {option.points.length} 个点 · {formatDistance(meters)} · {formatDuration(totalMinutes)}
            </p>
          </div>
          <span className="ai-plan-card__status">
            {optionAdopted ? '已采用' : previewing ? '地图预览中' : `${option.points.length} 个点`}
          </span>
        </div>

        {option.summary ? <p className="ai-plan-card__summary">{option.summary}</p> : null}

        <div className="ai-plan-card__points">
          {previewPoints.map((point, index) => (
            <div className="ai-plan-card__point" key={`${option.id}-${point.day_index}-${point.name}-${index}`}>
              <span className="ai-plan-card__point-number">{String(index + 1).padStart(2, '0')}</span>
              <span className="ai-plan-card__point-copy">
                <strong>{point.name}</strong>
                <small>
                  DAY {String(point.day_index + 1).padStart(2, '0')}
                  {point.stay_minutes ? ` · 停留 ${point.stay_minutes} 分钟` : ''}
                </small>
              </span>
              <PoiRatingTag poiId={point.amap_poi_id} />
            </div>
          ))}
        </div>

        {option.points.length > PREVIEW_LIMIT ? (
          <button type="button" className="ai-plan-card__all-points" onClick={() => onInspect?.('points')}>
            查看全部 {option.points.length} 个点位
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="m6 3 5 5-5 5" />
            </svg>
          </button>
        ) : null}

        <div className="ai-plan-card__actions">
          {options.length > 1 ? (
            <button type="button" className="ai-plan-card__action" onClick={() => onInspect?.('compare')}>
              比较 {options.length} 个方案
            </button>
          ) : null}
          <button type="button" className="ai-plan-card__action" onClick={() => onPreview(option)}>
            {previewing ? '正在地图预览' : '地图预览'}
          </button>
          <button
            type="button"
            className="ai-plan-card__action ai-plan-card__action--primary"
            disabled={groupLocked}
            onClick={() => {
              if (!groupLocked) onAdopt(option)
            }}
          >
            {optionAdopted ? '✓ 已采用' : groupLocked ? '本组方案已锁定' : '采用当前方案'}
          </button>
        </div>
      </div>
    </section>
  )
}
