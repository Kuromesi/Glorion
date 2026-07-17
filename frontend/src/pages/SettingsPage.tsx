import { useState, useEffect, type CSSProperties } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import RevealText from '../components/RevealText'
import { useReveal } from '../hooks/use-reveal'
import { useAuthStore } from '../stores/auth-store'
import { canAccessAdmin } from '../lib/admin-access'
import { authApi } from '../api/auth'
import { aiApi } from '../api/ai'
import { customModelsApi } from '../api/custom-models'
import { usePlans } from '../hooks/use-plans'
import { useAiModels, useAiSettings, useSetDefaultModelCache } from '../hooks/use-ai'
import ModelSelector from '../components/ModelSelector'
import type { CustomModel } from '../types/settings'
import { useThemeStore } from '../stores/theme-store'
import './tab-page.css'
import './SettingsPage.css'

function StatCard({ value, label, tone }: { value: number; label: string; tone?: string }) {
  return (
    <div className="tab-card settings-stat">
      <div className="settings-stat__value" style={tone ? { color: tone } : undefined}>
        {value}
      </div>
      <div className="settings-stat__label">{label}</div>
    </div>
  )
}

export default function SettingsPage() {
  const revealRef = useReveal<HTMLDivElement>({ immediate: true })
  const navigate = useNavigate()
  const { user, token, setAuth, logout } = useAuthStore()

  useEffect(() => {
    if (token && !user) {
      authApi.me().then(({ data }) => setAuth(data.data, token))
    }
  }, [token, user, setAuth])

  const [customModels, setCustomModels] = useState<CustomModel[]>([])
  const [modelLoading, setModelLoading] = useState(false)
  // Shared React Query caches so the 规划 count, model list, and selected model
  // read from cache on tab switch instead of refetching from empty and flashing.
  const { data: plans = [] } = usePlans()
  const { data: models = [] } = useAiModels()
  const { data: aiSettings } = useAiSettings()
  const selectedModel = aiSettings?.default_model ?? ''
  const setDefaultModelCache = useSetDefaultModelCache()
  const { mode, toggleMode } = useThemeStore()

  useEffect(() => {
    customModelsApi
      .list()
      .then(({ data }) => setCustomModels(data.data.models))
      .catch(() => {})
  }, [token])

  const handleModelSelect = async (modelId: string) => {
    setModelLoading(true)
    try {
      await aiApi.updateSettings({ default_model: modelId })
      setDefaultModelCache(modelId)
    } finally {
      setModelLoading(false)
    }
  }

  const cityCount = new Set(plans.flatMap(p => p.cities)).size
  const dayTotal = plans.reduce((sum, p) => sum + (p.day_count || 0), 0)
  const publicCount = plans.filter(p => p.visibility === 'public').length

  return (
    <div className="tab-page">
      <div className="tab-page__shell settings-page" ref={revealRef}>
        <header className="tab-page__head">
          <div data-reveal style={{ '--i': 0 } as CSSProperties}>
            <p className="tab-page__kicker">账户与偏好</p>
            <h1 className="tab-page__title">
              <RevealText text="我的" />
            </h1>
          </div>
        </header>

        {/* Profile card */}
        <div className="tab-card settings-profile" data-reveal style={{ '--i': 1 } as CSSProperties}>
          <div className="settings-profile__top">
            <div className="tab-page__avatar settings-profile__avatar">
              {user?.avatar_url ? (
                <img src={user.avatar_url} alt={`${user.display_name}的头像`} />
              ) : (
                (user?.display_name || '?')[0].toUpperCase()
              )}
            </div>
            <div className="settings-profile__identity">
              <div className="settings-profile__name">{user?.display_name || '加载中...'}</div>
              <div className="settings-profile__email">{user?.email || ''}</div>
            </div>
            <button
              type="button"
              className="settings-profile__edit"
              aria-label="编辑资料"
              onClick={() => navigate('/profile/edit')}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
              </svg>
              编辑
            </button>
          </div>
          <div className="settings-profile__joined">
            注册时间：{user?.created_at ? new Date(user.created_at).toLocaleDateString() : '-'}
          </div>
        </div>

        {/* Travel stats */}
        <div className="settings-stats" data-reveal style={{ '--i': 2 } as CSSProperties}>
          <StatCard value={plans.length} label="规划" />
          <StatCard value={cityCount} label="城市" tone="var(--accent)" />
          <StatCard value={dayTotal} label="天旅程" tone="var(--info)" />
          <StatCard value={publicCount} label="已公开" tone="var(--primary-hover)" />
        </div>

        {/* Appearance — dark mode toggle (heading + toggle share one reveal beat) */}
        <div className="tab-sec" data-reveal style={{ '--i': 3 } as CSSProperties}>
          <h2>外观</h2>
        </div>
        <button
          onClick={toggleMode}
          aria-label={mode === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
          className="tab-card settings-row settings-row--button"
          data-reveal
          style={{ '--i': 3 } as CSSProperties}
        >
          <span className="settings-row__label">{mode === 'dark' ? '深色模式' : '浅色模式'}</span>
          <span className={`settings-toggle${mode === 'dark' ? ' is-on' : ''}`} aria-hidden="true">
            <span className="settings-toggle__knob" />
          </span>
        </button>

        <Link
          to="/settings/memory"
          className="tab-card settings-row settings-row--link"
          data-reveal
          style={{ '--i': 4 } as CSSProperties}
        >
          <span className="settings-row__label">AI 记忆</span>
          <span className="settings-row__chevron">→</span>
        </Link>

        {models.length > 0 && (
          <div className="settings-model" data-reveal style={{ '--i': 5 } as CSSProperties}>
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

        {/* Admin entry — only visible to active admins */}
        {canAccessAdmin(user) && (
          <Link
            to="/admin"
            className="tab-card settings-row settings-row--link"
            data-reveal
            style={{ '--i': 6 } as CSSProperties}
          >
            <span className="settings-row__label">管理后台</span>
            <span className="settings-row__chevron">→</span>
          </Link>
        )}

        {/* Actions */}
        <button
          onClick={() => {
            logout()
            navigate('/login')
          }}
          className="tab-card settings-row settings-row--button settings-logout"
          data-reveal
          style={{ '--i': 7 } as CSSProperties}
        >
          退出登录
        </button>
      </div>
    </div>
  )
}
