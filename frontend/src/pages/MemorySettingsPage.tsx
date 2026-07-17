import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { aiApi } from '../api/ai'
import { memoryApi, type Memory, type MemoryCategory, type MemorySource, type TravelProfile } from '../api/memory'
import MemoryEditSheet from '../components/memory/MemoryEditSheet'
import { useToast } from '../components/toast-context'
import { aiSettingsQueryKey, useAiSettings } from '../hooks/use-ai'
import { memoriesKey, travelProfileKey, useMemories, useTravelProfile } from '../hooks/use-memory'
import './MemorySettingsPage.css'

type ProfileDraft = {
  budgetLevel: string
  travelPace: string
  dietary: string[]
  interests: string[]
  defaultCompanions: string
  mobilityNotes: string
}

type TagField = 'dietary' | 'interests'
type TextExtraField = 'default_companions' | 'mobility_notes'

const emptyDraft: ProfileDraft = {
  budgetLevel: '',
  travelPace: '',
  dietary: [],
  interests: [],
  defaultCompanions: '',
  mobilityNotes: '',
}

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

function draftFromProfile(profile: TravelProfile | null | undefined): ProfileDraft {
  if (!profile) return emptyDraft
  return {
    budgetLevel: profile.budget_level ?? '',
    travelPace: profile.travel_pace ?? '',
    dietary: stringArray(profile.extra, 'dietary'),
    interests: stringArray(profile.extra, 'interests'),
    defaultCompanions: stringValue(profile.extra, 'default_companions'),
    mobilityNotes: stringValue(profile.extra, 'mobility_notes'),
  }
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

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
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

function TagEditor({
  field,
  label,
  values,
  disabled,
  onChange,
}: {
  field: TagField
  label: string
  values: string[]
  disabled: boolean
  onChange: (next: string[]) => void
}) {
  const [adding, setAdding] = useState(false)
  const [value, setValue] = useState('')

  const finishAdding = () => {
    const nextValue = value.trim()
    if (nextValue && !values.includes(nextValue)) onChange([...values, nextValue])
    setValue('')
    setAdding(false)
  }

  return (
    <div className="chips">
      {values.map(item => (
        <span key={item} className={`chip${field === 'interests' ? ' interest' : ''}`}>
          {item}
          <button
            type="button"
            className="x"
            aria-label={`移除${label}：${item}`}
            disabled={disabled}
            onClick={() => onChange(values.filter(valueItem => valueItem !== item))}
          >
            <CloseIcon />
          </button>
        </span>
      ))}
      {adding ? (
        <input
          className="chip-input"
          value={value}
          aria-label={`添加${label}`}
          autoFocus
          disabled={disabled}
          onChange={event => setValue(event.target.value)}
          onBlur={finishAdding}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            }
            if (event.key === 'Escape') {
              setValue('')
              setAdding(false)
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="chip-add"
          aria-label={`添加${label}`}
          disabled={disabled}
          onClick={() => setAdding(true)}
        >
          <PlusIcon />
        </button>
      )}
    </div>
  )
}

export default function MemorySettingsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const { data: profile } = useTravelProfile()
  const { data: memories = [], isLoading: memoriesLoading } = useMemories()
  const { data: settings } = useAiSettings()
  const [draft, setDraft] = useState<ProfileDraft>(emptyDraft)
  const [editing, setEditing] = useState<Memory | 'new' | null>(null)
  const [savingProfile, setSavingProfile] = useState(false)
  const [toggling, setToggling] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const textSaveTimers = useRef<Partial<Record<TextExtraField, number>>>({})

  useEffect(() => setDraft(draftFromProfile(profile)), [profile])
  useEffect(
    () => () => {
      Object.values(textSaveTimers.current).forEach(timer => window.clearTimeout(timer))
    },
    [],
  )

  const groupedMemories = useMemo(
    () =>
      Object.fromEntries(
        memoryGroups.map(group => [group.category, memories.filter(memory => memory.category === group.category)]),
      ) as Record<MemoryCategory, Memory[]>,
    [memories],
  )
  const populatedMemoryGroups = memoryGroups.filter(group => groupedMemories[group.category].length > 0)

  const memoryOn = settings?.ai_memory_enabled ?? true
  const paceLabel = optionLabel(paceOptions, draft.travelPace)
  const budgetLabel = optionLabel(budgetOptions, draft.budgetLevel)
  const profileHighlights = [
    paceLabel ? `${paceLabel}节奏` : '',
    draft.dietary[0] ?? '',
    draft.interests[0] ?? '',
    budgetLabel ? `${budgetLabel}预算` : '',
  ].filter(Boolean)

  const persistProfile = async (patch: Parameters<typeof memoryApi.updateProfile>[0]) => {
    setSavingProfile(true)
    try {
      await memoryApi.updateProfile(patch)
      await queryClient.invalidateQueries({ queryKey: travelProfileKey })
    } catch {
      showToast('画像保存失败，请稍后重试', 'error')
    } finally {
      setSavingProfile(false)
    }
  }

  const updateExtra = (key: 'dietary' | 'interests' | 'default_companions' | 'mobility_notes', value: unknown) =>
    persistProfile({ extra: { [key]: value } })

  const scheduleTextExtraUpdate = (key: TextExtraField, value: string) => {
    const pending = textSaveTimers.current[key]
    if (pending) window.clearTimeout(pending)
    textSaveTimers.current[key] = window.setTimeout(() => {
      delete textSaveTimers.current[key]
      void updateExtra(key, value.trim())
    }, 450)
  }

  const flushTextExtraUpdate = (key: TextExtraField, value: string) => {
    const pending = textSaveTimers.current[key]
    if (!pending) return
    window.clearTimeout(pending)
    delete textSaveTimers.current[key]
    void updateExtra(key, value.trim())
  }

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
            <h2>旅行画像</h2>
            <span className="count">{savingProfile ? '保存中…' : '影响每次规划'}</span>
          </div>
          <section className="form-card" aria-label="旅行画像">
            <label className="frow">
              <span className="flabel">预算</span>
              <select
                className="sel"
                value={draft.budgetLevel}
                disabled={!memoryOn || savingProfile}
                onChange={event => {
                  const value = event.target.value
                  setDraft(previous => ({ ...previous, budgetLevel: value }))
                  void persistProfile({ budget_level: value })
                }}
              >
                <option value="" disabled>
                  请选择
                </option>
                {budgetOptions.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="frow">
              <span className="flabel">节奏</span>
              <select
                className="sel"
                value={draft.travelPace}
                disabled={!memoryOn || savingProfile}
                onChange={event => {
                  const value = event.target.value
                  setDraft(previous => ({ ...previous, travelPace: value }))
                  void persistProfile({ travel_pace: value })
                }}
              >
                <option value="" disabled>
                  请选择
                </option>
                {paceOptions.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="frow">
              <span className="flabel">饮食</span>
              <TagEditor
                field="dietary"
                label="饮食偏好"
                values={draft.dietary}
                disabled={!memoryOn || savingProfile}
                onChange={dietary => {
                  setDraft(previous => ({ ...previous, dietary }))
                  void updateExtra('dietary', dietary)
                }}
              />
            </div>
            <div className="frow">
              <span className="flabel">兴趣</span>
              <TagEditor
                field="interests"
                label="兴趣"
                values={draft.interests}
                disabled={!memoryOn || savingProfile}
                onChange={interests => {
                  setDraft(previous => ({ ...previous, interests }))
                  void updateExtra('interests', interests)
                }}
              />
            </div>
            <label className="frow col-layout">
              <span className="flabel full">常用同行</span>
              <input
                className="ta ta-single"
                value={draft.defaultCompanions}
                placeholder="例如：家人、朋友或独自旅行"
                disabled={!memoryOn}
                onChange={event => {
                  const value = event.target.value
                  setDraft(previous => ({ ...previous, defaultCompanions: value }))
                  scheduleTextExtraUpdate('default_companions', value)
                }}
                onBlur={() => flushTextExtraUpdate('default_companions', draft.defaultCompanions)}
              />
            </label>
            <label className="frow col-layout">
              <span className="flabel full">行动备注</span>
              <textarea
                className="ta"
                rows={2}
                value={draft.mobilityNotes}
                placeholder="例如：避免长时间徒步"
                disabled={!memoryOn}
                onChange={event => {
                  const value = event.target.value
                  setDraft(previous => ({ ...previous, mobilityNotes: value }))
                  scheduleTextExtraUpdate('mobility_notes', value)
                }}
                onBlur={() => flushTextExtraUpdate('mobility_notes', draft.mobilityNotes)}
              />
            </label>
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
