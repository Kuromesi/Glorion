import { useState, useEffect } from 'react'
import type { TripPlan } from '../types/api'
import type { PlanPoint } from '../api/points'
import type { AvailableModel } from '../types/settings'
import { aiApi } from '../api/ai'
import ModelChip from './ModelChip'

interface Props {
  plan: TripPlan
  points: PlanPoint[]
  onClose: () => void
}

export default function AIChatPanel({ plan, points, onClose }: Props) {
  const [messages, setMessages] = useState<Array<{ role: 'ai' | 'user'; text: string }>>([
    { role: 'ai', text: '你好！我是你的 AI 旅行助手。有什么可以帮你的吗？' },
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)

  const [models, setModels] = useState<AvailableModel[]>([])
  const [defaultModel, setDefaultModel] = useState('claude-sonnet-4')
  const [currentModel, setCurrentModel] = useState('claude-sonnet-4')

  useEffect(() => {
    aiApi.getModels().then(({ data }) => setModels(data.data.models))
    aiApi.getSettings()
      .then(({ data }) => {
        setDefaultModel(data.data.default_model)
        setCurrentModel(data.data.default_model)
      })
      .catch(() => {})
  }, [])

  const handleSend = () => {
    if (!input.trim()) return
    const userMsg = input.trim()
    setMessages(prev => [...prev, { role: 'user', text: userMsg }])
    setInput('')
    setLoading(true)
    setTimeout(() => {
      const reply = points.length === 0
        ? '还没有添加任何地点。点击右上角「添加地点」搜索目的地，或者告诉我你想去哪里，我来帮你推荐！'
        : `看到你规划了「${plan.title}」，目前有 ${points.length} 个地点：${points.map(p => p.name).join('、')}。有什么想调整的吗？`
      setMessages(prev => [...prev, { role: 'ai', text: reply }])
      setLoading(false)
    }, 800)
  }

  return (
    <div style={{
      flex: 1, background: 'var(--cream)',
      borderRadius: '18px 18px 0 0', marginTop: -16,
      position: 'relative', zIndex: 15,
      boxShadow: '0 -8px 30px rgba(0,0,0,0.06)',
      display: 'flex', flexDirection: 'column',
      overflow: 'hidden',
    }}>
      <div style={{ width: 36, height: 4, background: '#c4bfb4', borderRadius: 2, margin: '10px auto 0' }} />

      <div style={{ padding: '10px 16px 8px', display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid #e8e4dc' }}>
        <div style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--forest)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth="2"><path d="M4 4h12v10H8l-4 3V4z"/></svg>
        </div>
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--forest)' }}>AI 旅行助手</div>
          <div style={{ fontSize: 9, color: 'var(--pencil)' }}>基于当前规划上下文</div>
        </div>
        {models.length > 0 && (
          <ModelChip
            models={models}
            currentModel={currentModel}
            defaultModel={defaultModel}
            onChange={setCurrentModel}
          />
        )}
        <button onClick={onClose} style={{
          background: 'none', border: 'none', cursor: 'pointer',
          fontSize: 13, color: 'var(--pencil)', padding: '2px 6px',
        }}>收起 ↓</button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px' }}>
        {messages.map((msg, i) => (
          <div key={i} style={{
            marginBottom: 8, display: 'flex',
            justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
          }}>
            <div style={{
              maxWidth: '82%', padding: '8px 12px',
              fontSize: 12, lineHeight: 1.6,
              borderRadius: msg.role === 'user' ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
              background: msg.role === 'user' ? '#fff' : 'rgba(26,92,76,0.07)',
              border: msg.role === 'user' ? '1px solid #e8e4dc' : 'none',
              color: msg.role === 'user' ? 'var(--ink)' : 'var(--forest)',
            }}>{msg.text}</div>
          </div>
        ))}
        {loading && (
          <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
            <div style={{
              padding: '8px 12px', borderRadius: '12px 12px 12px 2px',
              background: 'rgba(26,92,76,0.07)', fontSize: 12, color: 'var(--forest)',
            }}>
              <span style={{ display: 'inline-flex', gap: 3 }}>
                <span style={{ animation: 'pulse 1s infinite' }}>·</span>
                <span style={{ animation: 'pulse 1s infinite 0.2s' }}>·</span>
                <span style={{ animation: 'pulse 1s infinite 0.4s' }}>·</span>
              </span>
            </div>
          </div>
        )}
      </div>

      <div style={{ padding: '8px 12px 12px', borderTop: '1px solid #e8e4dc', display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleSend()}
          placeholder="问 AI 任何问题…"
          style={{
            flex: 1, background: '#fff', border: '1px solid #e8e4dc',
            borderRadius: 16, padding: '8px 14px', fontSize: 12,
            outline: 'none', color: 'var(--ink)',
          }}
        />
        <button onClick={handleSend} disabled={loading || !input.trim()} style={{
          width: 32, height: 32, borderRadius: '50%',
          background: input.trim() && !loading ? 'var(--forest)' : '#e8e4dc',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          border: 'none', cursor: input.trim() && !loading ? 'pointer' : 'default',
          flexShrink: 0, transition: 'background 0.2s',
        }}>
          <div style={{ width: 0, height: 0, borderLeft: '7px solid #fff', borderTop: '5px solid transparent', borderBottom: '5px solid transparent', marginLeft: 2 }} />
        </button>
      </div>
    </div>
  )
}
