import { describe, expect, it } from 'vitest'
import { parseAiStreamEvent } from './ai'

describe('parseAiStreamEvent', () => {
  it('parses question events with button options', () => {
    const event = parseAiStreamEvent('question', JSON.stringify({
      question: '你们更想要哪种节奏？',
      options: [
        { label: '轻松', value: '轻松' },
        { label: '紧凑', value: '紧凑' },
      ],
      allow_free_text: true,
    }))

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
    const event = parseAiStreamEvent('question', JSON.stringify({
      question: '你们更想要哪种节奏？',
      options: [
        { label: '轻松', value: '轻松' },
        { label: '紧凑', value: '紧凑' },
      ],
    }))

    expect(event).toMatchObject({
      type: 'question',
      question: {
        allowFreeText: true,
      },
    })
  })

  it('keeps custom question answers available even when allow_free_text is false', () => {
    const event = parseAiStreamEvent('question', JSON.stringify({
      question: '你们更想要哪种节奏？',
      options: [
        { label: '轻松', value: '轻松' },
        { label: '紧凑', value: '紧凑' },
      ],
      allow_free_text: false,
    }))

    expect(event).toMatchObject({
      type: 'question',
      question: {
        allowFreeText: true,
      },
    })
  })
})
