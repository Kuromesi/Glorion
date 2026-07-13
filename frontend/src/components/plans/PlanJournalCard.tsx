import type { TripPlan } from '../../types/api'
import { getPlanDayCount } from '../../utils/plan-utils'
import { formatPlanCities } from '../../utils/plan-cities'
import RouteArtwork from './RouteArtwork'

function formatDate(date: string): string {
  const [, month = '', day = ''] = date.split('-')
  return `${Number(month)}月${Number(day)}日`
}

function formatDateRange(startDate: string | null, endDate: string | null): string {
  if (!startDate) return '日期待定'
  if (!endDate || endDate === startDate) return formatDate(startDate)
  return `${formatDate(startDate)} – ${formatDate(endDate)}`
}

interface Props {
  plan: TripPlan
  featured: boolean
  index: number
  isOwner: boolean
  onOpen: () => void
  onDelete: () => void
}

export default function PlanJournalCard({ plan, featured, index, isOwner, onOpen, onDelete }: Props) {
  const days = plan.day_count > 0 ? plan.day_count : getPlanDayCount(plan)
  const badgeClass = !isOwner
    ? 'badge-ai'
    : plan.visibility === 'public'
      ? 'badge-public'
      : plan.visibility === 'friends'
        ? 'badge-ai'
        : 'badge-active'
  const badgeText = !isOwner
    ? '与我共享'
    : plan.visibility === 'public'
      ? '已公开'
      : plan.visibility === 'friends'
        ? '搭子可见'
        : '编辑中'

  return (
    <article
      className={`plan-journal-card${featured ? ' plan-journal-card--featured' : ''}`}
      style={{ '--card-index': index } as React.CSSProperties}
    >
      <RouteArtwork planId={plan.id} />
      <div className="plan-journal-card__content">
        <div className="plan-journal-card__heading">
          <div>
            <h2>{plan.title}</h2>
            <p>
              {[formatPlanCities(plan.cities), formatDateRange(plan.start_date, plan.end_date)].filter(Boolean).join(' · ')}
            </p>
          </div>
          {isOwner ? (
            <button
              type="button"
              className="plan-journal-card__delete"
              aria-label={`删除规划 ${plan.title}`}
              onClick={onDelete}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M5 6h10M8 6V4h4v2m-6 0 .7 10h6.6L14 6M8.5 9v4.5m3-4.5v4.5" />
              </svg>
            </button>
          ) : null}
        </div>
        <div className="plan-journal-card__footer">
          <span className={`badge ${badgeClass}`}>{badgeText}</span>
          {days ? (
            <span className="plan-journal-card__days">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <rect x="2" y="3.5" width="12" height="10" rx="2" />
                <path d="M2 6.5h12M5 2v3M11 2v3" />
              </svg>
              {days} 天
            </span>
          ) : null}
        </div>
      </div>
      <button type="button" className="plan-journal-card__open" aria-label={`打开${plan.title}`} onClick={onOpen} />
    </article>
  )
}
