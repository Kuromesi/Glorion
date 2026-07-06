// Backend images are served from /uploads on the same origin; API base has the shape <origin>/api/v1.
// client.ts hardcodes baseURL: '/api/v1' with no environment override, so keep this aligned.
const API_BASE = '/api/v1'
const ORIGIN = API_BASE.replace(/\/api\/v1\/?$/, '')

export function photoSrc(url: string): string {
  if (/^https?:\/\//.test(url)) return url
  return `${ORIGIN}${url}`
}
