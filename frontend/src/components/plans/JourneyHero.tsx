import type { CSSProperties } from 'react'
import type { TripPlan } from '../../types/api'
import { getPlanDayCount } from '../../utils/plan-utils'
import type { JourneyPhase } from './journey-phase'

function mdRange(start: string | null, end: string | null): string {
  const fmt = (d: string) => {
    const [, m = '', day = ''] = d.split('-')
    return `${Number(m)}/${Number(day)}`
  }
  if (!start) return '日期待定'
  if (!end || end === start) return fmt(start)
  return `${fmt(start)} – ${fmt(end)}`
}

interface Props {
  plan: TripPlan
  phase: JourneyPhase
  onOpen: () => void
}

export default function JourneyHero({ plan, phase, onOpen }: Props) {
  const days = plan.day_count > 0 ? plan.day_count : getPlanDayCount(plan)
  const cities = plan.cities.slice(0, 3).join(' · ')
  const extraCities = Math.max(0, plan.cities.length - 3)
  const citiesLabel = `${cities}${extraCities > 0 ? ` +${extraCities}` : ''}`
  const chipCount = Math.min(days || 0, 5)

  return (
    <button type="button" className="journey-hero" onClick={onOpen} aria-label={`打开${plan.title}`}>
      <div className="journey-hero__top">
        <span className={`journey-hero__phase${phase.live ? ' is-live' : ''}`}>
          {phase.live && <span className="journey-hero__dot" aria-hidden />}
          {phase.label}
        </span>
        <span className="journey-hero__dates">{mdRange(plan.start_date, plan.end_date)}</span>
      </div>

      {/* span, not h2/p: the parent <button> only permits phrasing content, and its
          aria-label already names the card, so heading semantics add nothing here. */}
      <span className="journey-hero__title">{plan.title}</span>
      {citiesLabel ? <span className="journey-hero__route">{citiesLabel}</span> : null}

      <div className="journey-hero__map" aria-hidden>
        <span className="journey-hero__glow" />
        <svg viewBox="0 0 330 120" preserveAspectRatio="none" width="100%" height="100%">
          <path
            d="M22 92 C 90 40, 140 100, 190 56 S 290 34, 312 72"
            fill="none"
            stroke="var(--primary)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="22" cy="92" r="5" fill="var(--primary)" />
          <circle cx="140" cy="80" r="4" fill="var(--on-dark-soft)" />
          <circle cx="190" cy="56" r="4" fill="var(--accent)" />
          <circle cx="312" cy="72" r="5" fill="var(--on-dark)" />
        </svg>
      </div>

      {chipCount > 1 && (
        <div className="journey-hero__days">
          {Array.from({ length: chipCount }, (_, i) => {
            const dayNo = i + 1
            const on = phase.live && dayNo === phase.currentDay
            return (
              <span key={i} className={`journey-hero__chip${on ? ' is-on' : ''}`}>
                <span className="journey-hero__chip-k">{on ? '今天' : `D${dayNo}`}</span>
                <span className="journey-hero__chip-n">{dayNo}</span>
              </span>
            )
          })}
        </div>
      )}

      <span className="journey-hero__cta" style={{ '--i': 0 } as CSSProperties}>
        打开行程 →
      </span>
    </button>
  )
}
