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

  it('keeps a question with no usable options as a free-text prompt', () => {
    // The chat panel always renders a built-in free-text entry, so a question
    // whose options are empty/malformed must still surface instead of being
    // dropped (which stranded the user on the intro sentence with no buttons).
    const event = parseAiStreamEvent(
      'question',
      JSON.stringify({
        question: '你想去天津的哪个区域？',
        options: [],
      }),
    )

    expect(event).toEqual({
      type: 'question',
      question: {
        question: '你想去天津的哪个区域？',
        options: [],
        allowFreeText: true,
      },
    })
  })

  it('degrades malformed options to a free-text prompt', () => {
    for (const options of ['invalid', [{}], [{ label: '   ' }], [42, null]]) {
      const event = parseAiStreamEvent(
        'question',
        JSON.stringify({ question: '你想去天津的哪个区域？', options }),
      )
      expect(event).toEqual({
        type: 'question',
        question: { question: '你想去天津的哪个区域？', options: [], allowFreeText: true },
      })
    }
  })

  it('keeps only usable options and drops blank ones', () => {
    const event = parseAiStreamEvent(
      'question',
      JSON.stringify({
        question: '你想去天津的哪个区域？',
        options: [{ label: '  ' }, { label: '海河沿线', value: '海河沿线' }],
      }),
    )
    expect(event).toMatchObject({
      type: 'question',
      question: { options: [{ label: '海河沿线', value: '海河沿线' }] },
    })
  })

  it('still drops a question event that has no question text', () => {
    expect(parseAiStreamEvent('question', JSON.stringify({ question: '  ', options: [] }))).toBeNull()
  })

  it('parses status events for the progress indicator', () => {
    const event = parseAiStreamEvent('status', JSON.stringify({ phase: 'started', label: '正在思考…' }))
    expect(event).toEqual({ type: 'status', phase: 'started', label: '正在思考…' })
  })

  it('tolerates a status event with a missing label', () => {
    const event = parseAiStreamEvent('status', JSON.stringify({ phase: 'started' }))
    expect(event).toMatchObject({ type: 'status', phase: 'started', label: '' })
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
