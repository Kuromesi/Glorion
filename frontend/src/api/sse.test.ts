import { describe, it, expect } from 'vitest'
import { createSseParser } from './sse'

describe('createSseParser', () => {
  it('parses a single event', () => {
    const events: Array<{ event: string; data: string }> = []
    const feed = createSseParser(e => events.push(e))
    feed('event: delta\ndata: {"text":"hi"}\n\n')
    expect(events).toEqual([{ event: 'delta', data: '{"text":"hi"}' }])
  })

  it('handles events split across chunks', () => {
    const events: Array<{ event: string; data: string }> = []
    const feed = createSseParser(e => events.push(e))
    feed('event: del')
    feed('ta\ndata: {"text":"a"}')
    feed('\n\n')
    expect(events).toEqual([{ event: 'delta', data: '{"text":"a"}' }])
  })

  it('parses multiple concatenated events', () => {
    const events: Array<{ event: string; data: string }> = []
    const feed = createSseParser(e => events.push(e))
    feed('event: delta\ndata: {"text":"a"}\n\nevent: done\ndata: {"content":"a"}\n\n')
    expect(events).toEqual([
      { event: 'delta', data: '{"text":"a"}' },
      { event: 'done', data: '{"content":"a"}' },
    ])
  })

  it('normalizes CRLF line endings', () => {
    const events: Array<{ event: string; data: string }> = []
    const feed = createSseParser(e => events.push(e))
    feed('event: delta\r\ndata: {"text":"hi"}\r\n\r\n')
    expect(events).toEqual([{ event: 'delta', data: '{"text":"hi"}' }])
  })

  it('joins multi-line data with newline', () => {
    const events: Array<{ event: string; data: string }> = []
    const feed = createSseParser(e => events.push(e))
    feed('event: delta\ndata: line1\ndata: line2\n\n')
    expect(events).toEqual([{ event: 'delta', data: 'line1\nline2' }])
  })
})
