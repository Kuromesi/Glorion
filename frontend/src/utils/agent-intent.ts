// Pure helpers for the homepage agent entry. Kept framework-free so they can be
// unit-tested under Vitest's node environment (the app has no component-test infra).

/** Placeholder destination city for an AI-created plan shell. The agent refines it
 *  during the conversation via the existing `update_plan` tool. */
export const PLACEHOLDER_CITY = '待定'

const MAX_TITLE_LEN = 40

/** Turn a free-text trip request into a provisional plan title:
 *  trim, collapse internal whitespace, cap at 40 chars, fallback to 新规划. */
export function derivePlanTitle(text: string): string {
  const cleaned = text.trim().replace(/\s+/g, ' ')
  if (!cleaned) return '新规划'
  return cleaned.length > MAX_TITLE_LEN ? cleaned.slice(0, MAX_TITLE_LEN) : cleaned
}

/** Example prompts shown under 帮我创建 (tap to prefill + submit). */
export const AGENT_CREATE_SUGGESTIONS: string[] = [
  '帮我规划一个 3 天的京都赏枫',
  '周末想去近郊，安排个轻松的两日游',
]

/** Example prompts shown under 帮我发现 (disabled this phase). */
export const AGENT_DISCOVER_SUGGESTIONS: string[] = ['帮我找找适合带娃的成都规划']
