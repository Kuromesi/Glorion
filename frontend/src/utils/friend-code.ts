const FRIEND_CODE_PATTERN = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/

function normalizeCode(value: string | null) {
  const code = value?.trim().toUpperCase() ?? ''
  return FRIEND_CODE_PATTERN.test(code) ? code : null
}

export function parseFriendCode(scannedText: string, expectedOrigin = window.location.origin) {
  const value = scannedText.trim()
  const bareCode = normalizeCode(value)
  if (bareCode) return bareCode

  try {
    const url = new URL(value, expectedOrigin)
    if (url.origin !== expectedOrigin || url.pathname.replace(/\/$/, '') !== '/friends') return null
    return normalizeCode(new URLSearchParams(url.hash.slice(1)).get('code') ?? url.searchParams.get('code'))
  } catch {
    return null
  }
}
