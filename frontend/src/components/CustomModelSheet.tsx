import { useState, useEffect } from 'react'
import type { CustomModel } from '../types/settings'
import { customModelsApi, type UpsertCustomModel } from '../api/custom-models'
import { useToast } from './toast-context'

interface Props {
  onClose: () => void
  onSaved: () => void
  editModel?: CustomModel
}

export default function CustomModelSheet({ onClose, onSaved, editModel }: Props) {
  const toast = useToast()

  const [apiFormat, setApiFormat] = useState<'openai' | 'anthropic'>(
    editModel?.api_format ?? 'openai',
  )
  const [modelId, setModelId] = useState(editModel?.model_id ?? '')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [baseUrl, setBaseUrl] = useState(editModel?.base_url ?? '')
  const [displayName, setDisplayName] = useState(editModel?.display_name ?? '')
  const [submitting, setSubmitting] = useState(false)

  // Reset fields when editModel changes
  useEffect(() => {
    if (editModel) {
      setApiFormat(editModel.api_format)
      setModelId(editModel.model_id)
      setApiKey('')
      setBaseUrl(editModel.base_url ?? '')
      setDisplayName(editModel.display_name ?? '')
    }
  }, [editModel])

  const handleSubmit = async () => {
    if (!modelId.trim()) {
      toast.showToast('请输入模型 ID', 'error')
      return
    }
    // In create mode, API key is required; in edit mode it's optional
    if (!editModel && !apiKey.trim()) {
      toast.showToast('请输入 API Key', 'error')
      return
    }

    setSubmitting(true)
    try {
      const payload: UpsertCustomModel = {
        model_id: modelId.trim(),
        api_format: apiFormat,
        base_url: baseUrl.trim() || undefined,
        display_name: displayName.trim() || undefined,
      }
      // Only send api_key if user typed something
      if (apiKey.trim()) {
        payload.api_key = apiKey.trim()
      }

      if (editModel) {
        await customModelsApi.update(editModel.id, payload)
        toast.showToast('模型已更新', 'success')
      } else {
        await customModelsApi.create(payload)
        toast.showToast('模型已接入', 'success')
      }
      onSaved()
      onClose()
    } catch (err: unknown) {
      // Extract error message from axios response
      const msg =
        err && typeof err === 'object' && 'response' in err
          ? ((err as { response?: { data?: { message?: string } } }).response?.data?.message ?? '保存失败')
          : '保存失败'
      toast.showToast(msg, 'error')
    } finally {
      setSubmitting(false)
    }
  }

  // Format colors matching mockup CSS vars
  const fmtOpenai = '#10a37f'
  const fmtAnthropic = '#c96442'

  return (
    <div
      role="presentation"
      onMouseDown={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(42, 42, 40, 0.45)',
        zIndex: 2000,
        display: 'flex',
        alignItems: 'flex-end',
        animation: 'cms-fade-in 0.2s ease both',
      }}
    >
      {/* Inline keyframes for animations */}
      <style>{`
        @keyframes cms-fade-in { from { opacity: 0; } to { opacity: 1; } }
        @keyframes cms-sheet-slide { from { transform: translateY(100%); } to { transform: translateY(0); } }
      `}</style>

      <div
        role="dialog"
        aria-modal="true"
        aria-label={editModel ? '编辑自有模型' : '接入自有模型'}
        onMouseDown={e => e.stopPropagation()}
        style={{
          background: 'var(--surface)',
          borderRadius: '20px 20px 0 0',
          width: '100%',
          maxWidth: 600,
          margin: '0 auto',
          padding: '0 0 32px',
          animation: 'cms-sheet-slide 0.38s cubic-bezier(0.22, 1, 0.36, 1) both',
        }}
      >
        {/* Handle bar */}
        <div
          style={{
            width: 36,
            height: 4,
            background: 'var(--text-faint)',
            borderRadius: 2,
            margin: '10px auto 0',
          }}
        />

        {/* Header */}
        <div
          style={{
            padding: '18px 20px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: 17,
              fontWeight: 700,
              color: 'var(--text)',
            }}
          >
            {editModel ? '编辑自有模型' : '接入自有模型'}
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{
              fontSize: 20,
              color: 'var(--text-muted)',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              width: 36,
              height: 36,
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background 0.15s',
            }}
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '0 20px' }}>
          {/* API format picker */}
          <div
            style={{
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: '0.04em',
              color: 'var(--text-muted)',
              marginBottom: 8,
            }}
          >
            API 协议格式
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
            {(['openai', 'anthropic'] as const).map(fmt => {
              const selected = apiFormat === fmt
              const color = fmt === 'openai' ? fmtOpenai : fmtAnthropic
              const label = fmt === 'openai' ? 'OA' : 'AN'
              const text = fmt === 'openai' ? 'OpenAI 格式' : 'Anthropic 格式'
              return (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setApiFormat(fmt)}
                  style={{
                    flex: 1,
                    padding: '10px 8px',
                    borderRadius: 12,
                    border: `1.5px solid ${selected ? color : 'var(--border)'}`,
                    background: selected
                      ? `color-mix(in srgb, ${color} 6%, var(--surface))`
                      : 'var(--surface)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 6,
                    transition: 'border-color 0.15s, background 0.15s',
                    fontSize: 11,
                    fontWeight: 600,
                    color: selected ? color : 'var(--text-muted)',
                  }}
                >
                  <div
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 6,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 11,
                      fontWeight: 700,
                      color: '#fff',
                      background: color,
                    }}
                  >
                    {label}
                  </div>
                  {text}
                </button>
              )
            })}
          </div>

          {/* Compatibility hint */}
          <div
            style={{
              fontSize: 10,
              color: 'var(--text-faint)',
              marginTop: -12,
              marginBottom: 16,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
              <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm0 2a1 1 0 110 2 1 1 0 010-2zm2 9H6v-1h1V7H6V6h3v5h1v1z" />
            </svg>
            DashScope、DeepSeek、硅基流动等均兼容 OpenAI 格式
          </div>

          {/* Model ID */}
          <div style={{ marginBottom: 16 }}>
            <label
              style={{
                display: 'block',
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: '0.04em',
                color: 'var(--text-muted)',
                marginBottom: 6,
              }}
            >
              模型 ID
            </label>
            <input
              value={modelId}
              onChange={e => setModelId(e.target.value)}
              placeholder="例如 qwen-plus、deepseek-chat"
              style={{
                width: '100%',
                padding: '11px 14px',
                borderRadius: 12,
                border: '1.5px solid var(--border)',
                background: 'var(--bg)',
                fontFamily: "'SF Mono', 'Fira Code', monospace",
                fontSize: 12,
                letterSpacing: '0.05em',
                color: 'var(--text)',
                outline: 'none',
                transition: 'border-color 0.15s',
                boxSizing: 'border-box',
              }}
              onFocus={e => (e.currentTarget.style.borderColor = 'var(--primary)')}
              onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')}
            />
            <div style={{ fontSize: 10, color: 'var(--text-faint)', marginTop: 5 }}>
              调用 API 时使用的模型标识符
            </div>
          </div>

          {/* API Key */}
          <div style={{ marginBottom: 16 }}>
            <label
              style={{
                display: 'block',
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: '0.04em',
                color: 'var(--text-muted)',
                marginBottom: 6,
              }}
            >
              API Key{editModel && '（留空则不修改）'}
            </label>
            <div style={{ position: 'relative' }}>
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={e => setApiKey(e.target.value)}
                placeholder={editModel ? editModel.key_hint : 'sk-...'}
                style={{
                  width: '100%',
                  padding: '11px 80px 11px 14px',
                  borderRadius: 12,
                  border: '1.5px solid var(--border)',
                  background: 'var(--bg)',
                  fontFamily: "'SF Mono', 'Fira Code', monospace",
                  fontSize: 12,
                  letterSpacing: '0.05em',
                  color: 'var(--text)',
                  outline: 'none',
                  transition: 'border-color 0.15s',
                  boxSizing: 'border-box',
                }}
                onFocus={e => (e.currentTarget.style.borderColor = 'var(--primary)')}
                onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')}
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                style={{
                  position: 'absolute',
                  right: 8,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  fontSize: 10,
                  fontWeight: 600,
                  color: 'var(--text-muted)',
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 6,
                  padding: '3px 8px',
                  cursor: 'pointer',
                  transition: 'background 0.12s',
                }}
              >
                {showKey ? '隐藏' : '显示'}
              </button>
            </div>
            <div
              style={{
                fontSize: 10,
                color: 'var(--text-faint)',
                marginTop: 5,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
                <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm0 2a1 1 0 110 2 1 1 0 010-2zm2 9H6v-1h1V7H6V6h3v5h1v1z" />
              </svg>
              Key 仅用于后端调用，前端不会读取明文
            </div>
          </div>

          {/* Base URL */}
          <div style={{ marginBottom: 16 }}>
            <label
              style={{
                display: 'block',
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: '0.04em',
                color: 'var(--text-muted)',
                marginBottom: 6,
              }}
            >
              Base URL
            </label>
            <input
              value={baseUrl}
              onChange={e => setBaseUrl(e.target.value)}
              placeholder="https://api.example.com/v1"
              style={{
                width: '100%',
                padding: '11px 14px',
                borderRadius: 12,
                border: '1.5px solid var(--border)',
                background: 'var(--bg)',
                fontFamily: 'var(--font-body)',
                fontSize: 14,
                color: 'var(--text)',
                outline: 'none',
                transition: 'border-color 0.15s',
                boxSizing: 'border-box',
              }}
              onFocus={e => (e.currentTarget.style.borderColor = 'var(--primary)')}
              onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')}
            />
            <div style={{ fontSize: 10, color: 'var(--text-faint)', marginTop: 5 }}>
              留空则使用各格式默认地址
            </div>
          </div>

          {/* Display name */}
          <div style={{ marginBottom: 16 }}>
            <label
              style={{
                display: 'block',
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: '0.04em',
                color: 'var(--text-muted)',
                marginBottom: 6,
              }}
            >
              显示名称（可选）
            </label>
            <input
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              placeholder="在模型列表中显示的名字"
              style={{
                width: '100%',
                padding: '11px 14px',
                borderRadius: 12,
                border: '1.5px solid var(--border)',
                background: 'var(--bg)',
                fontFamily: 'var(--font-body)',
                fontSize: 14,
                color: 'var(--text)',
                outline: 'none',
                transition: 'border-color 0.15s',
                boxSizing: 'border-box',
              }}
              onFocus={e => (e.currentTarget.style.borderColor = 'var(--primary)')}
              onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')}
            />
          </div>

          {/* Submit button */}
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting}
            style={{
              width: '100%',
              marginTop: 8,
              padding: 13,
              borderRadius: 12,
              border: 'none',
              background: 'var(--primary)',
              color: '#fff',
              fontFamily: 'var(--font-body)',
              fontSize: 14,
              fontWeight: 600,
              cursor: submitting ? 'not-allowed' : 'pointer',
              opacity: submitting ? 0.6 : 1,
              transition: 'background 0.15s, transform 0.12s',
            }}
          >
            {submitting ? '验证中...' : '验证并保存'}
          </button>

          {/* Security note */}
          <div
            style={{
              fontSize: 10,
              color: 'var(--text-faint)',
              textAlign: 'center',
              marginTop: 12,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
            }}
          >
            <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor" style={{ color: 'var(--text-faint)' }}>
              <path d="M8 1L2 4v4c0 3.5 2.6 6.8 6 7.5 3.4-.7 6-4 6-7.5V4L8 1zm0 2.2l4 2v3.3c0 2.6-1.8 5-4 5.5-2.2-.5-4-2.9-4-5.5V5.2l4-2z" />
            </svg>
            API key 加密存储于服务器，不会出现在前端
          </div>
        </div>
      </div>
    </div>
  )
}
