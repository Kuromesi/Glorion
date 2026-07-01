import type { AvailableModel } from '../types/settings'

interface Props {
  models: AvailableModel[]
  selected: string
  onSelect: (modelId: string) => void
  loading?: boolean
}

export default function ModelSelector({ models, selected, onSelect, loading }: Props) {
  return (
    <div style={{
      background: 'var(--cream)', borderRadius: 14,
      padding: 16, border: '1px solid var(--border)',
    }}>
      <div style={{
        fontSize: 11, fontWeight: 600, color: 'var(--pencil)',
        letterSpacing: 0.5, textTransform: 'uppercase' as const,
        marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6,
      }}>
        <span>✦</span> AI 规划搭档
      </div>

      {models.map((model) => {
        const isActive = model.id === selected
        return (
          <div
            key={model.id}
            onClick={() => !loading && onSelect(model.id)}
            style={{
              padding: 14, borderRadius: 12,
              border: `1.5px solid ${isActive ? 'var(--forest)' : 'var(--border)'}`,
              background: isActive ? 'rgba(26,92,76,0.04)' : 'transparent',
              marginBottom: 8, cursor: loading ? 'default' : 'pointer',
              transition: 'all 0.2s',
              opacity: loading ? 0.6 : 1,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <div style={{
                width: 32, height: 32, borderRadius: 10,
                background: isActive ? 'rgba(26,92,76,0.1)' : 'var(--paper)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 16, flexShrink: 0,
              }}>
                {model.icon}
              </div>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>{model.name}</div>
                <div style={{ fontSize: 10, color: 'var(--smoke)', marginTop: 1 }}>{model.provider}</div>
              </div>
              <div style={{
                marginLeft: 'auto', width: 20, height: 20, borderRadius: '50%',
                border: `1.5px solid ${isActive ? 'var(--forest)' : 'var(--border)'}`,
                background: isActive ? 'var(--forest)' : 'transparent',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0, transition: 'all 0.15s',
              }}>
                {isActive && <span style={{ color: '#fff', fontSize: 11, fontWeight: 700 }}>✓</span>}
              </div>
            </div>
            <div style={{ fontSize: 11, color: 'var(--pencil)', lineHeight: 1.5, paddingLeft: 42 }}>
              {model.description}
            </div>
            <div style={{ display: 'flex', gap: 4, paddingLeft: 42, marginTop: 6, flexWrap: 'wrap' as const }}>
              {model.tags.map((tag) => (
                <span key={tag} style={{
                  fontSize: 9, padding: '2px 7px', borderRadius: 5, fontWeight: 500,
                  background: tag === '推荐'
                    ? 'rgba(232,111,90,0.1)' : isActive ? 'rgba(26,92,76,0.08)' : 'var(--paper)',
                  color: tag === '推荐'
                    ? 'var(--coral)' : isActive ? 'var(--forest)' : 'var(--pencil)',
                  fontWeight: tag === '推荐' ? 600 : 500,
                }}>
                  {tag}
                </span>
              ))}
            </div>
          </div>
        )
      })}

      <div style={{
        display: 'flex', alignItems: 'center', gap: 6,
        marginTop: 12, padding: '10px 12px',
        background: 'rgba(26,92,76,0.04)', borderRadius: 8,
      }}>
        <span style={{ fontSize: 12 }}>💡</span>
        <span style={{ fontSize: 10, color: 'var(--pencil)', lineHeight: 1.5 }}>
          这里选的模型是新对话的默认搭档。你可以在聊天中临时切换，不影响这里的设置。
        </span>
      </div>
    </div>
  )
}
