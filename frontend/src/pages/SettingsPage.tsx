import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '../stores/auth-store'
import { authApi } from '../api/auth'
import { aiApi } from '../api/ai'
import ModelSelector from '../components/ModelSelector'
import type { AvailableModel } from '../types/settings'
import TabBar from '../components/TabBar'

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

  useEffect(() => {
    aiApi.getModels().then(({ data }) => setModels(data.data.models))
    if (token) {
      aiApi.getSettings().then(({ data }) => setSelectedModel(data.data.default_model))
    }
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

  return (
    <div style={{ minHeight: '100vh', background: 'var(--paper)' }}>
      <div style={{ maxWidth: 600, margin: '0 auto', padding: '40px 24px 100px' }}>
        <h1
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: 28,
            fontWeight: 700,
            color: 'var(--ink)',
            marginBottom: 32,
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

      <TabBar />
    </div>
  )
}
