/**
 * 相对时间标签：刚刚 / N 分钟前 / N 小时前 / M月D日。
 * 24 小时以内用相对表述，更久则回落到本地日期。
 * 无法解析的值原样返回，避免把 "Invalid Date" 展示给用户。
 */
export function relativeTimeLabel(value: string): string {
  const time = new Date(value)
  if (Number.isNaN(time.getTime())) return value
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - time.getTime()) / 60_000))
  if (elapsedMinutes < 1) return '刚刚'
  if (elapsedMinutes < 60) return `${elapsedMinutes} 分钟前`
  if (elapsedMinutes < 24 * 60) return `${Math.floor(elapsedMinutes / 60)} 小时前`
  return time.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}
