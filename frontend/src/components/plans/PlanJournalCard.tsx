import type { CSSProperties } from 'react'
import type { TripPlan } from '../../types/api'
import { getPlanDayCount } from '../../utils/plan-utils'
import { formatPlanCities } from '../../utils/plan-cities'

function formatDate(date: string): string {
  const [, month = '', day = ''] = date.split('-')
  return `${Number(month)}月${Number(day)}日`
}

function formatDateRange(startDate: string | null, endDate: string | null): string {
  if (!startDate) return '日期待定'
  if (!endDate || endDate === startDate) return `${formatDate(startDate)}出发`
  return `${formatDate(startDate)} – ${formatDate(endDate)}`
}

interface Props {
  plan: TripPlan
  isOwner: boolean
  onOpen: () => void
  onDelete: () => void
}

export default function PlanJournalCard({ plan, isOwner, onOpen, onDelete }: Props) {
  const days = plan.day_count > 0 ? plan.day_count : getPlanDayCount(plan)
  const cities = formatPlanCities(plan.cities)
  const badgeClass = !isOwner
    ? 'badge-ai'
    : plan.visibility === 'public'
      ? 'badge-public'
      : plan.visibility === 'friends'
        ? 'badge-ai'
        : 'badge-draft'
  const badgeText = !isOwner
    ? '与我共享'
    : plan.visibility === 'public'
      ? '已公开'
      : plan.visibility === 'friends'
        ? '搭子可见'
        : '草稿'

  return (
    <article className="tcard">
      <div className="tcard__top">
        <div className="tcard__headtext">
          <h3 className="tcard__title">{plan.title}</h3>
          {cities ? <p className="tcard__route">{cities}</p> : null}
        </div>
        <div className="tcard__actions">
          <span className={`badge ${badgeClass}`}>{badgeText}</span>
          {isOwner ? (
            <button type="button" className="tcard__delete" aria-label={`删除规划 ${plan.title}`} onClick={onDelete}>
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M5 6h10M8 6V4h4v2m-6 0 .7 10h6.6L14 6M8.5 9v4.5m3-4.5v4.5" />
              </svg>
            </button>
          ) : null}
        </div>
      </div>
      <div className="tcard__meta">
        {days ? (
          <>
            <span>
              <em style={{ fontFamily: 'var(--font-serif-num)', fontStyle: 'italic' } as CSSProperties}>{days}</em> 天
            </span>
            <span aria-hidden>·</span>
          </>
        ) : null}
        <span>{formatDateRange(plan.start_date, plan.end_date)}</span>
      </div>
      <button type="button" className="tcard__open" aria-label={`打开${plan.title}`} onClick={onOpen} />
    </article>
  )
}
