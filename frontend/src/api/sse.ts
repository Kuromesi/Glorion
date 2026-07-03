export interface SseMessage {
  event: string
  data: string
}

/**
 * Returns a feed(chunk) function for arbitrarily split SSE text.
 * Calls onMessage whenever a complete blank-line-delimited event is parsed.
 * Supports chunk boundaries, multiple events in one chunk, and multi-line data.
 */
export function createSseParser(onMessage: (msg: SseMessage) => void): (chunk: string) => void {
  let buffer = ''

  const flush = (raw: string) => {
    const lines = raw.split('\n')
    let event = 'message'
    const dataLines: string[] = []
    for (const line of lines) {
      if (line.startsWith('event:')) {
        event = line.slice(6).trim()
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).replace(/^ /, ''))
      }
    }
    if (dataLines.length > 0) {
      onMessage({ event, data: dataLines.join('\n') })
    }
  }

  return (chunk: string) => {
    buffer += chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    let idx: number
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const raw = buffer.slice(0, idx)
      buffer = buffer.slice(idx + 2)
      if (raw.length > 0) flush(raw)
    }
  }
}
