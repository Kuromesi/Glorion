import type { UserProfile } from '../types/api'

export interface ProfileFormValues {
  displayName: string
  bio: string
  homeCity: string
}

export type ProfileFormErrors = Partial<Record<keyof ProfileFormValues, string>>

const AVATAR_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])
const AVATAR_MAX_BYTES = 5 * 1024 * 1024

export function validateAvatarFile(file: File): string | null {
  if (!AVATAR_TYPES.has(file.type)) return '请选择 PNG、JPEG 或 WebP 图片'
  if (file.size > AVATAR_MAX_BYTES) return '头像图片不能超过 5 MB'
  return null
}

export function profileCharacterCount(value: string): number {
  return Array.from(value).length
}

function hasUnsafeIdentityCharacters(value: string): boolean {
  return Array.from(value).some(character => {
    const codePoint = character.codePointAt(0) ?? 0
    return (
      codePoint <= 0x1f ||
      (codePoint >= 0x7f && codePoint <= 0x9f) ||
      codePoint === 0x061c ||
      (codePoint >= 0x200b && codePoint <= 0x200f) ||
      (codePoint >= 0x202a && codePoint <= 0x202e) ||
      (codePoint >= 0x2066 && codePoint <= 0x2069) ||
      codePoint === 0xfeff
    )
  })
}

export function profileToForm(user: UserProfile): ProfileFormValues {
  return {
    displayName: user.display_name,
    bio: user.bio ?? '',
    homeCity: user.home_city ?? '',
  }
}

export function normalizeProfileForm(values: ProfileFormValues): ProfileFormValues {
  return {
    displayName: values.displayName.trim(),
    bio: values.bio.trim(),
    homeCity: values.homeCity.trim(),
  }
}

export function validateProfileForm(values: ProfileFormValues): ProfileFormErrors {
  const normalized = normalizeProfileForm(values)
  if (!normalized.displayName) return { displayName: '请输入昵称' }
  if (hasUnsafeIdentityCharacters(normalized.displayName)) return { displayName: '昵称包含不支持的字符' }
  if (profileCharacterCount(normalized.displayName) > 50) return { displayName: '昵称不能超过 50 个字' }
  if (profileCharacterCount(normalized.bio) > 100) return { bio: '个人简介不能超过 100 个字' }
  if (profileCharacterCount(normalized.homeCity) > 50) return { homeCity: '常驻城市不能超过 50 个字' }
  if (hasUnsafeIdentityCharacters(normalized.homeCity)) return { homeCity: '常驻城市包含不支持的字符' }
  return {}
}

export function isProfileFormDirty(values: ProfileFormValues, initial: ProfileFormValues): boolean {
  const normalized = normalizeProfileForm(values)
  const normalizedInitial = normalizeProfileForm(initial)
  return (
    normalized.displayName !== normalizedInitial.displayName ||
    normalized.bio !== normalizedInitial.bio ||
    normalized.homeCity !== normalizedInitial.homeCity
  )
}
