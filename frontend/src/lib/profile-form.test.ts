import { describe, expect, it } from 'vitest'
import { isProfileFormDirty, normalizeProfileForm, validateAvatarFile, validateProfileForm } from './profile-form'

const initial = { displayName: '小林同学', bio: '喜欢慢慢旅行', homeCity: '杭州' }

describe('profile form helpers', () => {
  it('normalizes surrounding whitespace without mutating the source', () => {
    const source = { displayName: '  小林同学  ', bio: '  喜欢慢慢旅行  ', homeCity: ' 杭州 ' }
    expect(normalizeProfileForm(source)).toEqual(initial)
    expect(source.displayName).toBe('  小林同学  ')
  })

  it('validates the profile field limits', () => {
    expect(validateProfileForm({ ...initial, displayName: '   ' })).toEqual({ displayName: '请输入昵称' })
    expect(validateProfileForm({ ...initial, displayName: '林'.repeat(51) })).toEqual({
      displayName: '昵称不能超过 50 个字',
    })
    expect(validateProfileForm({ ...initial, bio: '旅'.repeat(101) })).toEqual({ bio: '个人简介不能超过 100 个字' })
    expect(validateProfileForm({ ...initial, homeCity: '杭'.repeat(51) })).toEqual({
      homeCity: '常驻城市不能超过 50 个字',
    })
  })

  it('rejects unsafe control and bidirectional characters in public identity fields', () => {
    expect(validateProfileForm({ ...initial, displayName: '\u202Eadmin' })).toEqual({
      displayName: '昵称包含不支持的字符',
    })
    expect(validateProfileForm({ ...initial, homeCity: '杭\n州' })).toEqual({
      homeCity: '常驻城市包含不支持的字符',
    })
  })

  it('ignores surrounding whitespace when checking dirty state', () => {
    expect(isProfileFormDirty({ ...initial, displayName: ' 小林同学 ' }, initial)).toBe(false)
    expect(isProfileFormDirty({ ...initial, homeCity: '上海' }, initial)).toBe(true)
  })

  it('accepts supported avatar images and rejects unsafe or oversized files', () => {
    expect(validateAvatarFile(new File(['png'], 'avatar.png', { type: 'image/png' }))).toBeNull()
    expect(validateAvatarFile(new File(['svg'], 'avatar.svg', { type: 'image/svg+xml' }))).toBe(
      '请选择 PNG、JPEG 或 WebP 图片',
    )
    expect(
      validateAvatarFile(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.webp', { type: 'image/webp' })),
    ).toBe('头像图片不能超过 5 MB')
  })
})
