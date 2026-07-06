import { useState, useEffect } from 'react'
import type { AvailableModel, CustomModel } from '../types/settings'
import { customModelsApi } from '../api/custom-models'
import CustomModelSheet from './CustomModelSheet'
import Modal from './Modal'
import { useToast } from './toast-context'

interface Props {
  models: AvailableModel[]
  selected: string
  onSelect: (modelId: string) => void
  loading?: boolean
}

// Format accent colors matching mockup CSS vars
const FMT_COLORS = {
  openai: '#10a37f',
  anthropic: '#c96442',
} as const

export default function ModelSelector({ models, selected, onSelect, loading }: Props) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [customModels, setCustomModels] = useState<CustomModel[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editModel, setEditModel] = useState<CustomModel | undefined>(undefined)
  const [deleteTarget, setDeleteTarget] = useState<CustomModel | null>(null)

  // Load custom models when overlay opens
  const fetchCustomModels = () => {
    customModelsApi
      .list()
      .then(({ data }) => setCustomModels(data.data.models))
      .catch(() => {})
  }

  useEffect(() => {
    if (open) fetchCustomModels()
  }, [open])

  // Build merged list: platform models first, then custom
  const platformModels = models.filter(m => !m.is_custom)
  const customAsAvailable: AvailableModel[] = customModels.map(cm => ({
    id: cm.model_id,
    name: cm.display_name ?? cm.model_id,
    provider: cm.api_format === 'openai' ? 'OpenAI 格式' : 'Anthropic 格式',
    description: cm.base_url ?? '',
    tags: [],
    is_default: false,
    is_custom: true,
  }))

  const current = models.find(m => m.id === selected)

  const handlePick = (modelId: string) => {
    onSelect(modelId)
    setOpen(false)
  }

  const handleAddCustom = () => {
    setEditModel(undefined)
    setSheetOpen(true)
  }

  const handleEditCustom = (cm: CustomModel) => {
    setEditModel(cm)
    setSheetOpen(true)
  }

  const handleDeleteCustom = async () => {
    if (!deleteTarget) return
    try {
      await customModelsApi.remove(deleteTarget.id)
      toast.showToast('模型已删除', 'success')
      fetchCustomModels()
    } catch {
      toast.showToast('删除失败', 'error')
    } finally {
      setDeleteTarget(null)
    }
  }

  const handleSheetSaved = () => {
    fetchCustomModels()
  }

  // Determine format color for a model card
  const getFormatColor = (model: AvailableModel): string => {
    if (model.provider.toLowerCase().includes('anthropic')) return FMT_COLORS.anthropic
    return FMT_COLORS.openai
  }

  const getFormatBadge = (model: AvailableModel): { label: string; color: string } => {
    if (model.provider.toLowerCase().includes('anthropic')) return { label: 'AN', color: FMT_COLORS.anthropic }
    return { label: 'OA', color: FMT_COLORS.openai }
  }

  return (
    <>
      {/* Inline keyframes */}
      <style>{`
        @keyframes ms-slide-up { from { transform: translateY(100%); } to { transform: translateY(0); } }
      `}</style>

      {/* Compact entry row */}
      <button
        type="button"
        aria-label="选择默认 AI 模型"
        onClick={() => setOpen(true)}
        className="card"
        style={{
          width: '100%',
          padding: '14px 16px',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          textAlign: 'left',
        }}
      >
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            background: 'color-mix(in srgb, var(--primary) 10%, transparent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 14,
            flexShrink: 0,
            color: 'var(--primary)',
            fontWeight: 600,
          }}
        >
          ✦
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>AI 规划搭档</div>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', marginTop: 1 }}>
            {current?.name ?? '选择模型'}
          </div>
        </div>
        <span style={{ fontSize: 16, color: 'var(--text-faint)' }}>›</span>
      </button>

      {/* Full-screen selection overlay */}
      {open && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'var(--bg)',
            zIndex: 1000,
            display: 'flex',
            flexDirection: 'column',
            animation: 'ms-slide-up 0.35s cubic-bezier(0.22, 1, 0.36, 1) both',
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: '14px 20px',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              borderBottom: '1px solid var(--border)',
              background: 'var(--surface)',
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              aria-label="关闭模型选择"
              onClick={() => setOpen(false)}
              style={{
                width: 36,
                height: 36,
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '50%',
                color: 'var(--text)',
                fontSize: 20,
                transition: 'background 0.15s',
              }}
            >
              ←
            </button>
            <h2
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: 17,
                fontWeight: 700,
                color: 'var(--text)',
                margin: 0,
                flex: 1,
              }}
            >
              AI 规划搭档
            </h2>
            <button
              type="button"
              onClick={handleAddCustom}
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--primary)',
                background: 'none',
                border: '1px solid var(--primary)',
                borderRadius: 20,
                padding: '5px 12px',
                cursor: 'pointer',
                letterSpacing: '0.01em',
                transition: 'all 0.18s',
              }}
            >
              + 接入自有模型
            </button>
          </div>

          {/* Scrollable body */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px 100px' }}>
            {/* Platform models section */}
            {platformModels.length > 0 && (
              <>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: 'var(--text-muted)',
                    margin: '0 0 10px',
                  }}
                >
                  平台模型
                </div>
                {platformModels.map(model => (
                  <ModelCard
                    key={model.id}
                    model={model}
                    isActive={model.id === selected}
                    formatColor={getFormatColor(model)}
                    formatBadge={getFormatBadge(model)}
                    onClick={() => !loading && handlePick(model.id)}
                    loading={loading}
                  />
                ))}
              </>
            )}

            {/* Custom models section */}
            <div
              style={{
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                color: 'var(--text-muted)',
                margin: '20px 0 10px',
              }}
            >
              自有模型
            </div>

            {customAsAvailable.length === 0 && (
              <div
                style={{
                  textAlign: 'center',
                  padding: '24px 20px',
                  color: 'var(--text-faint)',
                  fontSize: 12,
                  lineHeight: 1.8,
                }}
              >
                接入自己的 API key 后<br />可使用任意兼容模型进行规划
              </div>
            )}

            {customAsAvailable.map((model, idx) => {
              const cm = customModels[idx]
              return (
                <ModelCard
                  key={model.id}
                  model={model}
                  isActive={model.id === selected}
                  formatColor={getFormatColor(model)}
                  formatBadge={getFormatBadge(model)}
                  onClick={() => !loading && handlePick(model.id)}
                  loading={loading}
                  isCustom
                  keyHint={cm.key_hint}
                  onEdit={() => handleEditCustom(cm)}
                  onDelete={() => setDeleteTarget(cm)}
                />
              )
            })}
          </div>
        </div>
      )}

      {/* Add/Edit sheet */}
      {sheetOpen && (
        <CustomModelSheet
          onClose={() => setSheetOpen(false)}
          onSaved={handleSheetSaved}
          editModel={editModel}
        />
      )}

      {/* Delete confirmation */}
      {deleteTarget && (
        <Modal
          title="删除自有模型"
          confirmText="删除"
          cancelText="取消"
          destructive
          onConfirm={handleDeleteCustom}
          onCancel={() => setDeleteTarget(null)}
        >
          <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.6 }}>
            确定要删除 <strong>{deleteTarget.display_name ?? deleteTarget.model_id}</strong> 吗？此操作不可撤销。
          </p>
        </Modal>
      )}
    </>
  )
}

/* ── Sub-component: individual model card ── */

interface CardProps {
  model: AvailableModel
  isActive: boolean
  formatColor: string
  formatBadge: { label: string; color: string }
  onClick: () => void
  loading?: boolean
  isCustom?: boolean
  keyHint?: string
  onEdit?: () => void
  onDelete?: () => void
}

function ModelCard({
  model,
  isActive,
  formatColor,
  formatBadge,
  onClick,
  loading,
  isCustom,
  keyHint,
  onEdit,
  onDelete,
}: CardProps) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') onClick() }}
      style={{
        background: isActive
          ? 'color-mix(in srgb, var(--primary) 4%, var(--surface))'
          : 'var(--surface)',
        border: `1px solid ${isActive ? 'var(--primary)' : 'var(--border)'}`,
        borderRadius: 16,
        padding: '14px 14px 14px 18px',
        marginBottom: 8,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        position: 'relative',
        cursor: loading ? 'default' : 'pointer',
        transition: 'border-color 0.18s, background 0.18s',
        overflow: 'hidden',
        opacity: loading ? 0.6 : 1,
      }}
    >
      {/* Left accent bar */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: 0,
          width: isActive ? 4 : 3,
          background: formatColor,
          borderRadius: '0 2px 2px 0',
          transition: 'width 0.2s cubic-bezier(0.34, 1.56, 0.64, 1)',
        }}
      />

      {/* Format badge */}
      <div
        style={{
          width: 36,
          height: 36,
          borderRadius: 10,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 11,
          fontWeight: 700,
          color: '#fff',
          flexShrink: 0,
          letterSpacing: '-0.02em',
          background: formatBadge.color,
        }}
      >
        {formatBadge.label}
      </div>

      {/* Model info */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: 'var(--text)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {model.name}
        </div>
        <div
          style={{
            fontSize: 11,
            color: 'var(--text-muted)',
            marginTop: 2,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {model.provider}{model.description ? ` · ${model.description}` : ''}
        </div>
        {/* Tags */}
        {model.tags.length > 0 && (
          <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
            {model.tags.map(tag => (
              <span
                key={tag}
                style={{
                  fontSize: 10,
                  fontWeight: 600,
                  padding: '2px 6px',
                  borderRadius: 6,
                  whiteSpace: 'nowrap',
                  background:
                    tag === '推荐'
                      ? 'color-mix(in srgb, var(--accent) 14%, transparent)'
                      : 'color-mix(in srgb, var(--primary) 10%, transparent)',
                  color: tag === '推荐' ? 'var(--accent)' : 'var(--primary)',
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        )}
        {/* Key hint for custom models */}
        {isCustom && keyHint && (
          <div
            style={{
              fontFamily: "'SF Mono', 'Fira Code', monospace",
              fontSize: 10,
              color: 'var(--text-faint)',
              letterSpacing: '0.1em',
              marginTop: 2,
            }}
          >
            {keyHint}
          </div>
        )}
      </div>

      {/* Right side: active check or custom actions */}
      {isActive && !isCustom && (
        <div
          style={{
            width: 22,
            height: 22,
            borderRadius: '50%',
            background: 'var(--primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            color: '#fff',
            fontSize: 13,
          }}
        >
          ✓
        </div>
      )}

      {isCustom && (
        <div style={{ display: 'flex', gap: 4, flexShrink: 0, alignItems: 'center' }}>
          {/* Active checkmark for custom too */}
          {isActive && (
            <div
              style={{
                width: 22,
                height: 22,
                borderRadius: '50%',
                background: 'var(--primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                color: '#fff',
                fontSize: 13,
                marginRight: 4,
              }}
            >
              ✓
            </div>
          )}
          <button
            type="button"
            title="编辑"
            onClick={e => { e.stopPropagation(); onEdit?.() }}
            style={{
              width: 30,
              height: 30,
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              borderRadius: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-faint)',
              fontSize: 14,
              transition: 'background 0.15s, color 0.15s',
            }}
          >
            ✎
          </button>
          <button
            type="button"
            title="删除"
            onClick={e => { e.stopPropagation(); onDelete?.() }}
            style={{
              width: 30,
              height: 30,
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              borderRadius: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-faint)',
              fontSize: 14,
              transition: 'background 0.15s, color 0.15s',
            }}
          >
            ×
          </button>
        </div>
      )}
    </div>
  )
}
