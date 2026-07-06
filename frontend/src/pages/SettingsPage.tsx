import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '../stores/auth-store'
import { authApi } from '../api/auth'
import { aiApi } from '../api/ai'
import { plansApi } from '../api/plans'
import ModelSelector from '../components/ModelSelector'
import type { AvailableModel } from '../types/settings'
import type { TripPlan } from '../types/api'
import { getStoredTheme, setTheme, type Theme } from '../utils/theme'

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
          color: color ?? 'var(--forest)',
        }}
      >
        {value}
      </div>
      <div style={{ fontSize: 12, color: 'var(--pencil)', marginTop: 5, fontWeight: 600 }}>{label}</div>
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
  const [selectedModel, setSelectedModel] = useState<string>('')
  const [modelLoading, setModelLoading] = useState(false)
  const [plans, setPlans] = useState<TripPlan[]>([])
  const [theme, setThemeState] = useState<Theme>(getStoredTheme)

  useEffect(() => {
    aiApi.getModels().then(({ data }) => setModels(data.data.models))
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

  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    setThemeState(next)
  }

  const cityCount = new Set(plans.map(p => p.destination_city).filter(Boolean)).size
  const dayTotal = plans.reduce((sum, p) => sum + (p.day_count || 0), 0)
  const publicCount = plans.filter(p => p.visibility === 'public').length

  return (
    <div style={{ minHeight: '100vh', background: 'var(--paper)' }}>
      <div style={{ maxWidth: 600, margin: '0 auto', padding: '40px 24px 100px' }}>
        <h1
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: 28,
            fontWeight: 700,
            color: 'var(--ink)',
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
                background: 'var(--forest)',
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
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--ink)' }}>
                {user?.display_name || '加载中...'}
              </div>
              <div style={{ fontSize: 13, color: 'var(--pencil)', marginTop: 2 }}>{user?.email || ''}</div>
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--pencil)' }}>
            注册时间：{user?.created_at ? new Date(user.created_at).toLocaleDateString() : '-'}
          </div>
        </div>

        {/* Travel stats */}
        <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
          <StatCard value={plans.length} label="规划" />
          <StatCard value={cityCount} label="城市" color="var(--coral)" />
          <StatCard value={dayTotal} label="天旅程" color="var(--sky)" />
          <StatCard value={publicCount} label="已公开" color="var(--forest-light)" />
        </div>

        {/* Appearance — dark mode toggle */}
        <button
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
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
              {theme === 'dark' ? '🌙' : '☀️'}
            </span>
            <span style={{ fontSize: 15, color: 'var(--ink)', fontWeight: 500 }}>
              {theme === 'dark' ? '深色模式' : '浅色模式'}
            </span>
          </span>
          {/* Track */}
          <span
            style={{
              width: 46,
              height: 26,
              borderRadius: 999,
              background: theme === 'dark' ? 'var(--forest)' : 'var(--smoke)',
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
                transform: theme === 'dark' ? 'translateX(20px)' : 'none',
                transition: 'transform 0.35s var(--ease-spring)',
              }}
            />
          </span>
        </button>

        {models.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <ModelSelector
              models={models}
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
              color: 'var(--coral)',
            }}
          >
            退出登录
          </button>
        </div>
      </div>
    </div>
  )
}
