/** Turn an API error into a user-facing Chinese message.
 *
 * The backend's `error.message` carries English implementation detail
 * (e.g. "conflict: user is already a member of this plan"), which must never
 * reach the UI. We map the stable `error.code` to Chinese copy instead. Callers
 * pass a `fallback` for unknown codes, and optional per-code `overrides` when a
 * code means something specific in that context (e.g. NOT_FOUND = "该邮箱未注册"
 * during an invite, vs a generic "未找到" elsewhere). */

interface ApiErrorShape {
  code?: string
  message?: string
}

function extractError(error: unknown): ApiErrorShape | undefined {
  return (error as { response?: { data?: { error?: ApiErrorShape } } })?.response?.data?.error
}

/** Default code → Chinese mapping shared across the app. Deliberately generic;
 * override per call when a code carries context-specific meaning. */
const DEFAULT_MESSAGES: Record<string, string> = {
  UNAUTHORIZED: '登录已过期，请重新登录',
  FORBIDDEN: '无权执行此操作',
  NOT_FOUND: '未找到相关内容',
  CONFLICT: '操作冲突，请刷新后重试',
  VALIDATION_ERROR: '请检查输入信息',
  PLAN_VERSION_CONFLICT: '规划已被他人修改，请刷新后重试',
  RATE_LIMITED: '操作过于频繁，请稍后再试',
  INTERNAL_ERROR: '服务器出错了，请稍后再试',
}

export function apiErrorMessage(
  error: unknown,
  fallback: string,
  overrides?: Record<string, string>,
): string {
  const code = extractError(error)?.code
  if (!code) return fallback
  return overrides?.[code] ?? DEFAULT_MESSAGES[code] ?? fallback
}
