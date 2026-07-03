// 后端图片挂在其 origin 的 /uploads 下；api 基址形如 <origin>/api/v1
// client.ts 硬编码 baseURL: '/api/v1'，无环境变量；此处保持一致。
const API_BASE = '/api/v1'
const ORIGIN = API_BASE.replace(/\/api\/v1\/?$/, '')

export function photoSrc(url: string): string {
  if (/^https?:\/\//.test(url)) return url
  return `${ORIGIN}${url}`
}
