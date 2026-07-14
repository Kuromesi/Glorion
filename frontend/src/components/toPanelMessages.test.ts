import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../api/ai'
import { PLAN_OPTIONS_FALLBACK_TEXT, toPanelMessages } from './ai-chat-messages'

function msg(partial: Partial<ChatMessage> & Pick<ChatMessage, 'role' | 'content'>): ChatMessage {
  return {
    id: 'id',
    conversation_id: 'conv',
    created_at: '2026-07-04T00:00:00Z',
    ...partial,
  }
}

describe('toPanelMessages', () => {
  it('rebuilds question buttons from persisted tool_calls', () => {
    const panel = toPanelMessages([
      msg({
        role: 'assistant',
        content: '您计划去几天？',
        tool_calls: {
          question: {
            question: '您计划去几天？',
            options: [
              { label: '3天', value: '3天' },
              { label: '5天', value: '5天' },
            ],
            allow_free_text: true,
          },
        },
      }),
    ])

    expect(panel).toHaveLength(1)
    expect(panel[0]).toMatchObject({
      role: 'ai',
      text: '您计划去几天？',
      question: {
        question: '您计划去几天？',
        options: [
          { label: '3天', value: '3天' },
          { label: '5天', value: '5天' },
        ],
        allowFreeText: true,
      },
    })
    expect(panel[0].answeredValue).toBeUndefined()
  })

  it('rebuilds a free-text-only question (no options) from persisted tool_calls', () => {
    const panel = toPanelMessages([
      msg({
        role: 'assistant',
        content: '你想去天津的哪个区域？',
        tool_calls: {
          question: {
            question: '你想去天津的哪个区域？',
            options: [],
            allow_free_text: true,
          },
        },
      }),
    ])

    expect(panel).toHaveLength(1)
    expect(panel[0]).toMatchObject({
      role: 'ai',
      text: '你想去天津的哪个区域？',
      question: {
        question: '你想去天津的哪个区域？',
        options: [],
        allowFreeText: true,
      },
    })
  })

  it('marks a question answered from the following user message', () => {
    const panel = toPanelMessages([
      msg({
        role: 'assistant',
        content: '您计划去几天？',
        tool_calls: {
          question: {
            question: '您计划去几天？',
            options: [{ label: '3天', value: '3天' }],
            allow_free_text: true,
          },
        },
      }),
      msg({ role: 'user', content: '3天' }),
    ])

    expect(panel[0].answeredValue).toBe('3天')
    expect(panel[1]).toMatchObject({ role: 'user', text: '3天' })
  })

  it('rebuilds plan options and falls back to preview text when content is empty', () => {
    const panel = toPanelMessages([
      msg({
        role: 'assistant',
        content: '',
        tool_calls: {
          plan_options: [
            {
              id: 'classic',
              title: '经典线',
              summary: null,
              points: [
                {
                  day_index: 1,
                  name: '外滩',
                  address: null,
                  amap_poi_id: null,
                  city: '上海',
                  longitude: 121.492,
                  latitude: 31.233,
                  stay_minutes: 60,
                  note: null,
                },
              ],
            },
          ],
        },
      }),
    ])

    expect(panel[0].text).toBe(PLAN_OPTIONS_FALLBACK_TEXT)
    expect(panel[0].planOptions).toHaveLength(1)
    expect(panel[0].planOptions?.[0].id).toBe('classic')
  })

  it('leaves plain assistant messages without question or plan options', () => {
    const panel = toPanelMessages([msg({ role: 'assistant', content: '好的，已经帮你安排好了。' })])

    expect(panel[0]).toEqual({ role: 'ai', text: '好的，已经帮你安排好了。' })
  })
})
