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
})
