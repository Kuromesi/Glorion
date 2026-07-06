import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Components } from 'react-markdown'

const components: Components = {
  p: ({ children }) => <p style={{ margin: '4px 0' }}>{children}</p>,
  ul: ({ children }) => <ul style={{ margin: '4px 0', paddingLeft: 18 }}>{children}</ul>,
  ol: ({ children }) => <ol style={{ margin: '4px 0', paddingLeft: 18 }}>{children}</ol>,
  li: ({ children }) => <li style={{ margin: '2px 0' }}>{children}</li>,
  h1: ({ children }) => <div style={{ fontSize: 14, fontWeight: 700, margin: '6px 0 2px' }}>{children}</div>,
  h2: ({ children }) => <div style={{ fontSize: 13, fontWeight: 700, margin: '6px 0 2px' }}>{children}</div>,
  h3: ({ children }) => <div style={{ fontSize: 12, fontWeight: 700, margin: '6px 0 2px' }}>{children}</div>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer" style={{ color: 'var(--primary)', textDecoration: 'underline' }}>
      {children}
    </a>
  ),
  code: ({ className, children }) => {
    const text = String(children ?? '')
    const isBlock = (className?.includes('language-') ?? false) || text.includes('\n')
    if (isBlock) {
      return <code className={className}>{children}</code>
    }
    return (
      <code style={{ background: 'rgba(0,0,0,0.06)', borderRadius: 4, padding: '1px 4px', fontSize: 11 }}>
        {children}
      </code>
    )
  },
  pre: ({ children }) => (
    <pre
      style={{
        background: 'rgba(0,0,0,0.06)',
        borderRadius: 6,
        padding: 8,
        overflowX: 'auto',
        fontSize: 11,
        margin: '4px 0',
      }}
    >
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 11, margin: '4px 0' }}>{children}</table>
  ),
  th: ({ children }) => (
    <th style={{ border: '1px solid #d8d3c8', padding: '2px 6px', textAlign: 'left' }}>{children}</th>
  ),
  td: ({ children }) => <td style={{ border: '1px solid #d8d3c8', padding: '2px 6px' }}>{children}</td>,
}

export default function MarkdownMessage({ content }: { content: string }) {
  return (
    <div style={{ fontSize: 12, lineHeight: 1.6, color: 'var(--primary)', wordBreak: 'break-word' }}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  )
}
