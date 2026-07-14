import { useMemo } from 'react'
import type { AiPlanOption } from '../../api/ai'
import { planWalkingMeters } from '../../utils/geo-utils'
import type { PlanCardView } from './types'
import { PLAN_CARD_SKINS, DEFAULT_PLAN_CARD_SKIN, type PlanCardSkin } from './skins'
import './plan-card.css'

const CJK_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const optionLabel = (index: number) => `方案${CJK_NUMERALS[index] ?? index + 1}`

interface PlanCardProps {
  options: AiPlanOption[]
  activePreviewId?: string | null
  adoptedId?: string | null
  /** Group locked = adopted here, or the conversation moved past this bubble.
   *  Derived by the caller from persisted history so it survives a refresh. */
  groupLocked: boolean
  /** Visual style. Defaults to {@link DEFAULT_PLAN_CARD_SKIN}; pass a value here
   *  to wire this to a global theme or user preference when skin selection ships. */
  skin?: PlanCardSkin
  onPreview: (option: AiPlanOption, locked: boolean) => void
  onAdopt: (option: AiPlanOption) => void
  onInspect?: (mode: 'points' | 'compare', options: AiPlanOption[], selectedId: string, groupLocked: boolean) => void
}

/**
 * Presentational dispatcher for the AI plan-options card. Owns data derivation
 * (selected option, distance, duration, lock state) and delegates *appearance*
 * to the active skin, so multiple visual styles share one source of truth.
 */
export default function PlanCard({
  options,
  activePreviewId,
  adoptedId,
  groupLocked,
  skin,
  onPreview,
  onAdopt,
  onInspect,
}: PlanCardProps) {
  const view = useMemo<PlanCardView | null>(() => {
    if (!options || options.length === 0) return null
    const selectedId = activePreviewId && options.some(o => o.id === activePreviewId) ? activePreviewId : options[0].id
    const option = options.find(o => o.id === selectedId) ?? options[0]
    const previewing = activePreviewId === option.id
    const optionAdopted = option.id === adoptedId
    const meters = planWalkingMeters(option.points)
    const totalMinutes = option.points.reduce(
      (sum, p) => sum + (typeof p.stay_minutes === 'number' && p.stay_minutes > 0 ? p.stay_minutes : 0),
      0,
    )
    const cities = option.points.map(p => p.city).filter((c): c is string => !!c)
    const cityLabel = cities.length > 0 && cities.every(c => c === cities[0]) ? cities[0] : null
    return {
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
      onPreview: opt => onPreview(opt, groupLocked),
      onAdopt,
      onInspect: mode => onInspect?.(mode, options, option.id, groupLocked),
    }
  }, [options, activePreviewId, adoptedId, groupLocked, onPreview, onAdopt, onInspect])

  if (!view) return null
  const Skin = PLAN_CARD_SKINS[skin ?? DEFAULT_PLAN_CARD_SKIN]
  return <Skin view={view} />
}
