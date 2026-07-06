import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '../stores/auth-store'
import { authApi } from '../api/auth'
import { aiApi } from '../api/ai'
import { plansApi } from '../api/plans'
import { customModelsApi } from '../api/custom-models'
import ModelSelector from '../components/ModelSelector'
import type { AvailableModel, CustomModel } from '../types/settings'
import type { TripPlan } from '../types/api'
import { useThemeStore } from '../stores/theme-store'
import { paletteList } from '../utils/themes'

function StatCard({ value, label, color }: { value: number; label: string; color?: string }) {
  return (
    <div
      className="card"
      style={{ flex: 1, minWidth: 96, padding: '16px 18px' }}
    >
      <div
        style={{
          fontFamily: 'var(--font-display)',
          fontSize: 32,
          fontWeight: 700,
          lineHeight: 1,
          color: color ?? 'var(--primary)',
        }}
      >
        {value}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 5, fontWeight: 600 }}>{label}</div>
    </div>
  )
}

export default function SettingsPage() {
  const navigate = useNavigate()
  const { user, token, setAuth, logout } = useAuthStore()

  useEffect(() => {
    if (token && !user) {
      authApi.me().then(({ data }) => setAuth(data.data, token))
    }
  }, [token, user, setAuth])

  const [models, setModels] = useState<AvailableModel[]>([])
  const [customModels, setCustomModels] = useState<CustomModel[]>([])
  const [selectedModel, setSelectedModel] = useState<string>('')
  const [modelLoading, setModelLoading] = useState(false)
  const [plans, setPlans] = useState<TripPlan[]>([])
  const { palette, mode, setPalette, toggleMode } = useThemeStore()

  useEffect(() => {
    aiApi.getModels().then(({ data }) => setModels(data.data.models))
    customModelsApi
      .list()
      .then(({ data }) => setCustomModels(data.data.models))
      .catch(() => {})
    if (token) {
      aiApi.getSettings().then(({ data }) => setSelectedModel(data.data.default_model))
    }
    plansApi
      .list()
      .then(({ data }) => setPlans(data.data))
      .catch(() => setPlans([]))
  }, [token])

  const handleModelSelect = async (modelId: string) => {
    setModelLoading(true)
    try {
      await aiApi.updateSettings({ default_model: modelId })
      setSelectedModel(modelId)
    } finally {
      setModelLoading(false)
    }
  }

  const cityCount = new Set(plans.map(p => p.destination_city).filter(Boolean)).size
  const dayTotal = plans.reduce((sum, p) => sum + (p.day_count || 0), 0)
  const publicCount = plans.filter(p => p.visibility === 'public').length

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
      <div style={{ maxWidth: 600, margin: '0 auto', padding: '40px 24px 100px' }}>
        <h1
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: 28,
            fontWeight: 700,
            color: 'var(--text)',
            marginBottom: 24,
          }}
        >
          我的
        </h1>

        {/* Profile card */}
        <div className="card" style={{ padding: 24, marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20 }}>
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                background: 'var(--primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                fontSize: 22,
                fontWeight: 700,
              }}
            >
              {(user?.display_name || '?')[0].toUpperCase()}
            </div>
            <div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>
                {user?.display_name || '加载中...'}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>{user?.email || ''}</div>
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            注册时间：{user?.created_at ? new Date(user.created_at).toLocaleDateString() : '-'}
          </div>
        </div>

        {/* Travel stats */}
        <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
          <StatCard value={plans.length} label="规划" />
          <StatCard value={cityCount} label="城市" color="var(--accent)" />
          <StatCard value={dayTotal} label="天旅程" color="var(--info)" />
          <StatCard value={publicCount} label="已公开" color="var(--primary-hover)" />
        </div>

        {/* Theme palette picker */}
        <div className="card" style={{ padding: '16px 20px', marginBottom: 16 }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-muted)',
              marginBottom: 12,
            }}
          >
            主题配色
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            {paletteList.map(p => {
              const active = p.id === palette
              return (
                <button
                  key={p.id}
                  onClick={() => setPalette(p.id)}
                  aria-label={`切换到${p.name}配色`}
                  aria-pressed={active}
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 8,
                    padding: '12px 8px',
                    borderRadius: 14,
                    cursor: 'pointer',
                    background: 'var(--surface)',
                    border: active ? '2px solid var(--primary)' : '2px solid var(--border)',
                    boxShadow: active ? '0 0 0 3px var(--primary-10)' : 'none',
                    transition: 'border-color 0.2s, box-shadow 0.2s',
                  }}
                >
                  <span style={{ display: 'flex', gap: 4 }} aria-hidden="true">
                    <span style={{ width: 14, height: 14, borderRadius: '50%', background: p.light.primary }} />
                    <span style={{ width: 14, height: 14, borderRadius: '50%', background: p.light.accent }} />
                    <span style={{ width: 14, height: 14, borderRadius: '50%', background: p.light.info }} />
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{p.name}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Appearance — dark mode toggle */}
        <button
          onClick={toggleMode}
          aria-label={mode === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
          className="card"
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            marginBottom: 16,
            cursor: 'pointer',
            border: '1px solid var(--border)',
            textAlign: 'left',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 17 }} aria-hidden="true">
              {mode === 'dark' ? '🌙' : '☀️'}
            </span>
            <span style={{ fontSize: 15, color: 'var(--text)', fontWeight: 500 }}>
              {mode === 'dark' ? '深色模式' : '浅色模式'}
            </span>
          </span>
          {/* Track */}
          <span
            style={{
              width: 46,
              height: 26,
              borderRadius: 999,
              background: mode === 'dark' ? 'var(--primary)' : 'var(--text-faint)',
              position: 'relative',
              transition: 'background 0.35s var(--ease-out)',
              flexShrink: 0,
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: 3,
                left: 3,
                width: 20,
                height: 20,
                borderRadius: '50%',
                background: '#fff',
                boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
                transform: mode === 'dark' ? 'translateX(20px)' : 'none',
                transition: 'transform 0.35s var(--ease-spring)',
              }}
            />
          </span>
        </button>

        {models.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <ModelSelector
              models={[
                ...models,
                ...customModels.map(cm => ({
                  id: cm.model_id,
                  name: cm.display_name ?? cm.model_id,
                  provider: cm.api_format === 'openai' ? 'OpenAI 格式' : 'Anthropic 格式',
                  description: cm.base_url ?? '',
                  tags: [],
                  is_default: false,
                  is_custom: true,
                })),
              ]}
              selected={selectedModel}
              onSelect={handleModelSelect}
              loading={modelLoading}
            />
          </div>
        )}

        {/* Actions */}
        <div className="card" style={{ overflow: 'hidden' }}>
          <button
            onClick={() => {
              logout()
              navigate('/login')
            }}
            style={{
              width: '100%',
              padding: '16px 20px',
              background: 'none',
              border: 'none',
              textAlign: 'left',
              cursor: 'pointer',
              fontSize: 15,
              color: 'var(--accent)',
            }}
          >
            退出登录
          </button>
        </div>
      </div>
    </div>
  )
}
