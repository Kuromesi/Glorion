import { useEffect, useState } from 'react'
import { memoryApi, type Memory, type MemoryCategory } from '../../api/memory'
import { useToast } from '../toast-context'

interface MemoryEditSheetProps {
  memory: Memory | null
  onClose: () => void
  onSaved: () => void
}

const categories: { value: MemoryCategory; label: string }[] = [
  { value: 'preference', label: '偏好' },
  { value: 'fact', label: '事实' },
  { value: 'experience', label: '经历' },
]

function parseTags(value: string) {
  return [
    ...new Set(
      value
        .split(/[\s,，]+/)
        .map(tag => tag.trim())
        .filter(Boolean),
    ),
  ]
}

export default function MemoryEditSheet({ memory, onClose, onSaved }: MemoryEditSheetProps) {
  const { showToast } = useToast()
  const [category, setCategory] = useState<MemoryCategory>(memory?.category ?? 'preference')
  const [content, setContent] = useState(memory?.content ?? '')
  const [tags, setTags] = useState(memory?.tags.join('  ') ?? '')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, saving])

  const save = async () => {
    const trimmedContent = content.trim()
    if (!trimmedContent) {
      showToast('请输入记忆内容', 'error')
      return
    }

    setSaving(true)
    try {
      const parsedTags = parseTags(tags)
      if (memory) {
        await memoryApi.updateMemory(memory.id, { content: trimmedContent, tags: parsedTags })
        showToast('记忆已更新', 'success')
      } else {
        await memoryApi.createMemory({ category, content: trimmedContent, tags: parsedTags })
        showToast('记忆已添加', 'success')
      }
      onSaved()
      onClose()
    } catch {
      showToast('保存失败，请稍后重试', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="sheet-scrim memory-sheet-scrim" role="presentation" onMouseDown={() => !saving && onClose()}>
      <section
        className="sheet memory-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="memory-sheet-title"
        onMouseDown={event => event.stopPropagation()}
      >
        <div className="grip" aria-hidden="true" />
        <h3 id="memory-sheet-title">{memory ? '编辑记忆' : '添加记忆'}</h3>
        <p className="sub">{memory ? '改成你希望 AI 记住的样子。' : '写下你希望 AI 在规划时记住的事。'}</p>

        <p className="field-label">类别</p>
        <div className="seg" role="group" aria-label="记忆类别">
          {categories.map(item => (
            <button
              key={item.value}
              type="button"
              className={`opt${category === item.value ? ' on' : ''}`}
              aria-pressed={category === item.value}
              disabled={Boolean(memory) || saving}
              title={memory ? '已有记忆的类别不可修改' : undefined}
              onClick={() => setCategory(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <label className="memory-sheet__field">
          <span className="field-label">内容</span>
          <textarea
            className="input"
            rows={3}
            value={content}
            maxLength={1000}
            autoFocus
            disabled={saving}
            onChange={event => setContent(event.target.value)}
          />
        </label>

        <label className="memory-sheet__field">
          <span className="field-label">标签</span>
          <input
            className="input"
            value={tags}
            disabled={saving}
            placeholder="用空格或逗号分隔"
            onChange={event => setTags(event.target.value)}
          />
        </label>

        <div className="sheet-acts">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn primary" disabled={saving} onClick={save}>
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </section>
    </div>
  )
}
