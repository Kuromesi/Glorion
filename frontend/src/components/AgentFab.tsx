import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { plansApi } from '../api/plans'
import { aiApi } from '../api/ai'
import { spawnGlowPulse } from '../utils/ripple'
import { PLACEHOLDER_CITY } from '../utils/agent-intent'
import AgentSheet from './AgentSheet'

export default function AgentFab() {
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()

  const handleSubmit = async (text: string) => {
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const { data: titleRes } = await aiApi.generatePlanTitle(text)
      const title = titleRes.data.title
      const { data } = await plansApi.create({
        title,
        destination_city: PLACEHOLDER_CITY,
      })
      setOpen(false)
      navigate(`/plans/${data.data.id}/edit`, { state: { openAI: true, initialPrompt: text } })
    } catch {
      setError('规划创建失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <button
        aria-label="问 Glorion 助手"
        className="agent-fab"
        onClick={e => {
          spawnGlowPulse(e)
          setError(null)
          setOpen(true)
        }}
      >
        <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v3m0 12v3m9-9h-3M6 12H3m13.5-6.5-2 2m-5 5-2 2m0-9 2 2m5 5 2 2" />
        </svg>
      </button>
      {open && (
        <AgentSheet
          onSubmit={handleSubmit}
          onClose={() => setOpen(false)}
          submitting={submitting}
          error={error}
        />
      )}
    </>
  )
}
