export function toCompletedProcessLabel(label: string): string {
  const normalized = label.trim().replace(/[.…]+$/, '')
  if (!normalized) return ''
  if (normalized === '正在思考') return '理解需求'
  if (normalized === '正在生成') return '整理回复'
  if (normalized === '正在等待你的选择') return '准备问题'
  return normalized.replace(/^正在/, '')
}

export function appendCompletedProcessStep(steps: string[], label: string | null): string[] {
  if (!label) return steps
  const completed = toCompletedProcessLabel(label)
  if (!completed || steps[steps.length - 1] === completed) return steps
  return [...steps, completed]
}
