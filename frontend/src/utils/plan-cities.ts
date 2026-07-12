// frontend/src/utils/plan-cities.ts
/** Display label for a plan's derived cities: '' | '上海' | '上海 +2'. */
export function formatPlanCities(cities: string[]): string {
  if (!cities || cities.length === 0) return ''
  if (cities.length === 1) return cities[0]
  return `${cities[0]} +${cities.length - 1}`
}
