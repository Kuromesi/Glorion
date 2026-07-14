import type { AiPlanOption } from '../../api/ai'

/**
 * Normalized view-model handed to every plan-card skin. `<PlanCard>` derives it
 * once so all skins stay consistent — a skin only decides *how* to draw this,
 * never *what* the numbers are. Add a field here when a new skin needs more data.
 */
export interface PlanCardView {
  /** All options in this plan group (drives the tab switcher). */
  options: AiPlanOption[]
  /** Id of the currently selected / previewed option. */
  selectedId: string
  /** Resolved selected option. */
  option: AiPlanOption
  /** This option is being previewed on the map right now. */
  previewing: boolean
  /** This option was adopted into the itinerary. */
  optionAdopted: boolean
  /** The whole group is locked (adopted here, or the conversation moved on). */
  groupLocked: boolean
  /** Total walking distance across the option's points, in meters. */
  meters: number
  /** Sum of per-point stay_minutes; 0 when the model gave no durations. */
  totalMinutes: number
  /** Shared city when every point agrees on one, else null. */
  cityLabel: string | null
  /** 方案一/二/三 label for a tab index. */
  optionLabel: (index: number) => string
  /** Preview an option on the map. */
  onPreview: (option: AiPlanOption) => void
  /** Adopt an option into the itinerary. */
  onAdopt: (option: AiPlanOption) => void
  /** Open the full point directory or the option comparison inside the chat panel. */
  onInspect?: (mode: 'points' | 'compare') => void
}
