import { describe, expect, it } from 'vitest'
import { appendCompletedProcessStep, toCompletedProcessLabel } from './ai-process-activity'

describe('AI process step helpers', () => {
  it('turns active labels into concise completed labels', () => {
    expect(toCompletedProcessLabel('正在思考…')).toBe('理解需求')
    expect(toCompletedProcessLabel('正在搜索地点：西湖')).toBe('搜索地点：西湖')
    expect(toCompletedProcessLabel('正在生成…')).toBe('整理回复')
  })

  it('does not append adjacent duplicate steps', () => {
    expect(appendCompletedProcessStep(['理解需求'], '正在思考…')).toEqual(['理解需求'])
    expect(appendCompletedProcessStep(['理解需求'], '正在查看当前行程')).toEqual(['理解需求', '查看当前行程'])
  })

  it('ignores empty process labels', () => {
    const steps = ['理解需求']
    expect(appendCompletedProcessStep(steps, null)).toBe(steps)
    expect(appendCompletedProcessStep(steps, ' … ')).toBe(steps)
  })
})
