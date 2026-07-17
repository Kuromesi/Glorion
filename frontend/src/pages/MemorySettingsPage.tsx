import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { aiApi } from '../api/ai'
import { memoryApi, type Memory, type MemoryCategory, type MemorySource } from '../api/memory'
import MemoryEditSheet from '../components/memory/MemoryEditSheet'
import { useToast } from '../components/toast-context'
import { aiSettingsQueryKey, useAiSettings } from '../hooks/use-ai'
import { memoriesKey, useMemories, useTravelProfile } from '../hooks/use-memory'
import './MemorySettingsPage.css'

const budgetOptions = [
  { value: 'budget', label: '经济型' },
  { value: 'moderate', label: '适中' },
  { value: 'comfort', label: '舒适型' },
  { value: 'luxury', label: '奢华型' },
]

const paceOptions = [
  { value: 'relaxed', label: '轻松' },
  { value: 'balanced', label: '均衡' },
  { value: 'packed', label: '充实' },
]

const memoryGroups: { category: MemoryCategory; label: string }[] = [
  { category: 'preference', label: '偏好' },
  { category: 'fact', label: '事实' },
  { category: 'experience', label: '经历' },
]

const sourceLabels: Record<MemorySource, { label: string; className: string }> = {
  ai_extracted: { label: 'AI 记的', className: 'src-ai' },
  user_stated: { label: '你说过', className: 'src-user' },
  manual: { label: '手动', className: 'src-manual' },
}

function stringArray(extra: Record<string, unknown> | undefined, key: string) {
  const value = extra?.[key]
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function stringValue(extra: Record<string, unknown> | undefined, key: string) {
  const value = extra?.[key]
  return typeof value === 'string' ? value : ''
}

function optionLabel(options: { value: string; label: string }[], value: string) {
  return options.find(option => option.value === value)?.label ?? ''
}

function updatedLabel(updatedAt: string | undefined) {
  if (!updatedAt) return '等待首次更新'
  const timestamp = new Date(updatedAt).getTime()
  if (!Number.isFinite(timestamp)) return '最近更新'
  const days = Math.max(0, Math.floor((Date.now() - timestamp) / 86_400_000))
  if (days === 0) return '更新于今天'
  if (days === 1) return '更新于昨天'
  return `更新于 ${days} 天前`
}

function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m15 18-6-6 6-6" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

function EditIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </svg>
  )
}

function DeleteIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
    </svg>
  )
}

function SourceIcon({ source }: { source: MemorySource }) {
  if (source === 'ai_extracted') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m12 3 2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />
      </svg>
    )
  }
  if (source === 'user_stated') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20 6 9 17l-5-5" />
      </svg>
    )
  }
  return <PlusIcon />
}

export default function MemorySettingsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const { data: profile } = useTravelProfile()
  const { data: memories = [], isLoading: memoriesLoading } = useMemories()
  const { data: settings } = useAiSettings()
  const [editing, setEditing] = useState<Memory | 'new' | null>(null)
  const [toggling, setToggling] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const groupedMemories = useMemo(
    () =>
      Object.fromEntries(
        memoryGroups.map(group => [group.category, memories.filter(memory => memory.category === group.category)]),
      ) as Record<MemoryCategory, Memory[]>,
    [memories],
  )
  const populatedMemoryGroups = memoryGroups.filter(group => groupedMemories[group.category].length > 0)

  const memoryOn = settings?.ai_memory_enabled ?? true
  const paceLabel = optionLabel(paceOptions, profile?.travel_pace ?? '')
  const budgetLabel = optionLabel(budgetOptions, profile?.budget_level ?? '')
  const dietary = stringArray(profile?.extra, 'dietary').filter(item => item.trim())
  const interests = stringArray(profile?.extra, 'interests').filter(item => item.trim())
  const defaultCompanions = stringValue(profile?.extra, 'default_companions').trim()
  const mobilityNotes = stringValue(profile?.extra, 'mobility_notes').trim()
  const profileHighlights = [
    paceLabel ? `${paceLabel}节奏` : '',
    dietary[0] ?? '',
    interests[0] ?? '',
    budgetLabel ? `${budgetLabel}预算` : '',
  ].filter(Boolean)

  const toggleMemory = async () => {
    if (!settings) return
    const next = !memoryOn
    setToggling(true)
    try {
      const response = await aiApi.updateSettings({
        default_model: settings.default_model,
        ai_memory_enabled: next,
      })
      queryClient.setQueryData(aiSettingsQueryKey, response.data.data)
      await queryClient.invalidateQueries({ queryKey: aiSettingsQueryKey })
      showToast(next ? 'AI 记忆已开启' : 'AI 记忆已暂停', 'success')
    } catch {
      showToast('记忆开关更新失败，请稍后重试', 'error')
    } finally {
      setToggling(false)
    }
  }

  const removeMemory = async (id: string) => {
    setDeletingId(id)
    try {
      await memoryApi.deleteMemory(id)
      await queryClient.invalidateQueries({ queryKey: memoriesKey() })
      showToast('已删除', 'success')
    } catch {
      showToast('删除失败，请稍后重试', 'error')
    } finally {
      setDeletingId(null)
    }
  }

  const memorySaved = () => queryClient.invalidateQueries({ queryKey: memoriesKey() })

  return (
    <main className="memory-settings-page">
      <div className="memory-settings-page__shell">
        <nav className="navbar" aria-label="页面导航">
          <button type="button" className="back" aria-label="返回设置" onClick={() => navigate('/settings')}>
            <BackIcon />
          </button>
          <h1>AI 记忆</h1>
        </nav>

        <section className={`dossier${memoryOn ? '' : ' muted'}`} aria-labelledby="memory-dossier-title">
          {memoryOn ? <div className="grain" aria-hidden="true" /> : null}
          <div className="d-top">
            <span className={memoryOn ? 'd-live' : 'd-paused'}>
              {memoryOn ? <span className="rdot" aria-hidden="true" /> : null}
              {memoryOn ? '记忆已开启' : '记忆已关闭'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={memoryOn}
              aria-label={memoryOn ? '暂停 AI 记忆' : '开启 AI 记忆'}
              className={`toggle ${memoryOn ? 'on' : 'off'}`}
              disabled={!settings || toggling}
              onClick={toggleMemory}
            />
          </div>
          <h2 id="memory-dossier-title">AI 眼中的你</h2>
          {memoryOn ? (
            <p className="synth">
              {profileHighlights.length > 0 ? (
                <>
                  偏爱<em>{profileHighlights.slice(0, 3).join('、')}</em>的旅行者，AI 会结合你的画像与记忆规划每次出发。
                </>
              ) : (
                '补充旅行画像与记忆后，AI 会逐渐了解你的偏好与习惯。'
              )}
            </p>
          ) : (
            <p className="synth">关闭后，AI 规划时不会读取任何记忆，也不再自动记录新内容。已存的记忆仍保留。</p>
          )}
          <div className="d-foot">
            <span className="k">
              <span className="num">{memories.length}</span> 条记忆
            </span>
            <span className="k">· {updatedLabel(profile?.updated_at)}</span>
          </div>
        </section>

        {!memoryOn ? (
          <aside className="off-note">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v5M12 16h.01" />
            </svg>
            <p>
              <b>记忆已暂停。</b>下面的画像与条目不会参与规划，重新打开开关即可恢复。
            </p>
          </aside>
        ) : null}

        <div className={`memory-settings-content${memoryOn ? '' : ' dim'}`} aria-disabled={!memoryOn}>
          <div className="sec-head">
            <h2>AI 学到的画像</h2>
            <span className="count">影响每次规划</span>
          </div>
          <p className="profile-intro">AI 会在对话中逐渐了解并更新你的画像。</p>
          <section className="form-card" aria-label="旅行画像">
            <div className="frow">
              <span className="flabel">预算</span>
              <span className={budgetLabel ? 'profile-value' : 'profile-placeholder'}>
                {budgetLabel || 'AI 尚未了解'}
              </span>
            </div>
            <div className="frow">
              <span className="flabel">节奏</span>
              <span className={paceLabel ? 'profile-value' : 'profile-placeholder'}>
                {paceLabel || 'AI 尚未了解'}
              </span>
            </div>
            <div className="frow">
              <span className="flabel">饮食</span>
              {dietary.length > 0 ? (
                <div className="chips">
                  {dietary.map(item => (
                    <span key={item} className="chip">
                      {item}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="profile-placeholder">AI 尚未了解</span>
              )}
            </div>
            <div className="frow">
              <span className="flabel">兴趣</span>
              {interests.length > 0 ? (
                <div className="chips">
                  {interests.map(item => (
                    <span key={item} className="chip interest">
                      {item}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="profile-placeholder">AI 尚未了解</span>
              )}
            </div>
            <div className="frow">
              <span className="flabel">常用同行</span>
              <span className={defaultCompanions ? 'profile-value' : 'profile-placeholder'}>
                {defaultCompanions || 'AI 尚未了解'}
              </span>
            </div>
            <div className="frow">
              <span className="flabel">行动备注</span>
              <span className={mobilityNotes ? 'profile-value' : 'profile-placeholder'}>
                {mobilityNotes || 'AI 尚未了解'}
              </span>
            </div>
          </section>

          <div className="sec-head sec-gap">
            <h2>记忆条目</h2>
            <span className="count">共 {memories.length} 条</span>
          </div>

          {memoriesLoading ? <p className="memory-empty">正在读取记忆…</p> : null}
          {!memoriesLoading && memories.length === 0 ? (
            <p className="memory-empty">还没有记忆，手动添加一条吧。</p>
          ) : null}
          {populatedMemoryGroups.map(group => (
            <section key={group.category} aria-labelledby={`memory-group-${group.category}`}>
              <h3 className="mgroup-label" id={`memory-group-${group.category}`}>
                {group.label} · {groupedMemories[group.category].length}
              </h3>
              {groupedMemories[group.category].map(memory => {
                const source = sourceLabels[memory.source]
                return (
                  <article className="mcard" key={memory.id}>
                    <div className="mc-top">
                      <p className="mc-text">{memory.content}</p>
                      <div className="mc-acts">
                        <button type="button" aria-label="编辑记忆" onClick={() => setEditing(memory)}>
                          <EditIcon />
                        </button>
                        <button
                          type="button"
                          className="del"
                          aria-label="删除记忆"
                          disabled={deletingId === memory.id}
                          onClick={() => void removeMemory(memory.id)}
                        >
                          <DeleteIcon />
                        </button>
                      </div>
                    </div>
                    <div className="mc-foot">
                      <span className={`src ${source.className}`}>
                        <SourceIcon source={memory.source} />
                        {source.label}
                      </span>
                      {memory.tags.length > 0 ? (
                        <div className="mc-tags" aria-label="标签">
                          {memory.tags.map(tag => (
                            <span key={tag}>{tag}</span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </article>
                )
              })}
            </section>
          ))}

          <button type="button" className="add-btn" onClick={() => setEditing('new')}>
            <PlusIcon />
            手动添加记忆
          </button>
        </div>
      </div>

      {editing ? (
        <MemoryEditSheet
          key={editing === 'new' ? 'new' : editing.id}
          memory={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={memorySaved}
        />
      ) : null}
    </main>
  )
}
