import type { ComponentType } from 'react'
import type { PlanCardView } from '../types'
import BoardingPassPlanCard from './BoardingPassPlanCard'
import EditorialPlanCard from './EditorialPlanCard'

/**
 * Registered visual styles ("skins") for the AI plan card.
 *
 * To add a skin: create `skins/<Name>PlanCard.tsx` that renders a
 * `{ view }: { view: PlanCardView }`, then register it in the map below and add
 * its key to the union. Everything else (data, tab switching, adopt/preview
 * wiring) is handled by `<PlanCard>` and shared across skins.
 */
export type PlanCardSkin = 'editorial' | 'boarding-pass'

export const PLAN_CARD_SKINS: Record<PlanCardSkin, ComponentType<{ view: PlanCardView }>> = {
  editorial: EditorialPlanCard,
  'boarding-pass': BoardingPassPlanCard,
}

/** Fallback skin when none is specified. Wire skin selection to this default. */
export const DEFAULT_PLAN_CARD_SKIN: PlanCardSkin = 'editorial'
