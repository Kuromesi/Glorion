// Pure helpers for the homepage agent entry. Kept framework-free so they can be
// unit-tested under Vitest's node environment (the app has no component-test infra).

/** Example prompts shown under 帮我创建 (tap to prefill + submit). */
export const AGENT_CREATE_SUGGESTIONS: string[] = [
  '帮我规划一个 3 天的京都赏枫',
  '周末想去近郊，安排个轻松的两日游',
]

/** Example prompts shown under 帮我发现 (disabled this phase). */
export const AGENT_DISCOVER_SUGGESTIONS: string[] = ['帮我找找适合带娃的成都规划']
