// Escape a string for safe interpolation into innerHTML (used by imperative
// AMap overlay markers that build HTML strings). Guards against XSS from
// user-provided point names / addresses.
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
