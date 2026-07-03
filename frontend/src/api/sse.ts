export interface SseMessage {
  event: string
  data: string
}

/**
 * 返回一个 feed(chunk) 函数：把任意切分的 SSE 文本喂进去，
 * 每当解析出一个完整事件（以空行分隔）就回调 onMessage。
 * 支持跨 chunk 边界、多事件粘包、多行 data。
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
