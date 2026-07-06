import { describe, expect, it } from 'vitest'
import { parseAiStreamEvent } from './ai'

describe('parseAiStreamEvent', () => {
  it('parses question events with button options', () => {
    const event = parseAiStreamEvent(
      'question',
      JSON.stringify({
        question: '你们更想要哪种节奏？',
        options: [
          { label: '轻松', value: '轻松' },
          { label: '紧凑', value: '紧凑' },
        ],
        allow_free_text: true,
      }),
    )

    expect(event).toEqual({
      type: 'question',
      question: {
        question: '你们更想要哪种节奏？',
        options: [
          { label: '轻松', value: '轻松' },
          { label: '紧凑', value: '紧凑' },
        ],
        allowFreeText: true,
      },
    })
  })

  it('allows custom question answers when the event omits allow_free_text', () => {
    const event = parseAiStreamEvent(
      'question',
      JSON.stringify({
        question: '你们更想要哪种节奏？',
        options: [
          { label: '轻松', value: '轻松' },
          { label: '紧凑', value: '紧凑' },
        ],
      }),
    )

    expect(event).toMatchObject({
      type: 'question',
      question: {
        allowFreeText: true,
      },
    })
  })

  it('keeps custom question answers available even when allow_free_text is false', () => {
    const event = parseAiStreamEvent(
      'question',
      JSON.stringify({
        question: '你们更想要哪种节奏？',
        options: [
          { label: '轻松', value: '轻松' },
          { label: '紧凑', value: '紧凑' },
        ],
        allow_free_text: false,
      }),
    )

    expect(event).toMatchObject({
      type: 'question',
      question: {
        allowFreeText: true,
      },
    })
  })

  it('parses plan option events with preview points', () => {
    const event = parseAiStreamEvent(
      'plan_options',
      JSON.stringify({
        options: [
          {
            id: 'classic',
            title: '经典夜景线',
            summary: '外滩到陆家嘴',
            points: [
              {
                day_index: 1,
                name: '外滩',
                address: '中山东一路',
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
      }),
    )

    expect(event).toEqual({
      type: 'plan_options',
      options: [
        {
          id: 'classic',
          title: '经典夜景线',
          summary: '外滩到陆家嘴',
          points: [
            {
              day_index: 1,
              name: '外滩',
              address: '中山东一路',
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
    })
  })
})
