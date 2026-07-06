// Time-aware greeting. Buckets the local hour into morning / afternoon / evening.
export function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 12) return '早上好'
  if (hour >= 12 && hour < 18) return '下午好'
  return '晚上好'
}

export function greeting(now: Date = new Date()): string {
  return greetingFor(now.getHours())
}
