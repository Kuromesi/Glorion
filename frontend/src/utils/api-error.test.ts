import { describe, expect, it } from 'vitest'
import { apiErrorMessage } from './api-error'

const err = (code?: string, message?: string) => ({
  response: { data: { error: { code, message } } },
})

describe('apiErrorMessage', () => {
  it('maps a known code to its default Chinese message', () => {
    expect(apiErrorMessage(err('CONFLICT', 'conflict: user is already a member'), '兜底')).toBe(
      '操作冲突，请刷新后重试',
    )
  })

  it('never leaks the raw backend message', () => {
    const result = apiErrorMessage(err('NOT_FOUND', 'no user found with that email'), '兜底')
    expect(result).not.toContain('no user found')
  })

  it('prefers a per-call override over the default for the same code', () => {
    expect(
      apiErrorMessage(err('NOT_FOUND', 'no user found with that email'), '兜底', {
        NOT_FOUND: '该邮箱未注册',
      }),
    ).toBe('该邮箱未注册')
  })

  it('falls back when the code is unknown', () => {
    expect(apiErrorMessage(err('WEIRD_CODE'), '兜底')).toBe('兜底')
  })

  it('falls back when there is no structured error at all', () => {
    expect(apiErrorMessage(new Error('boom'), '兜底')).toBe('兜底')
    expect(apiErrorMessage(undefined, '兜底')).toBe('兜底')
  })
})
