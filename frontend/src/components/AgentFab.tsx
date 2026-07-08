import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { plansApi } from '../api/plans'
import { useToast } from './toast-context'
import { spawnRipple } from '../utils/ripple'
import { derivePlanTitle, PLACEHOLDER_CITY } from '../utils/agent-intent'
import AgentSheet from './AgentSheet'

export default function AgentFab() {
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const navigate = useNavigate()
  const { showToast } = useToast()

  const handleSubmit = async (text: string) => {
    if (submitting) return
    setSubmitting(true)
    try {
      const { data } = await plansApi.create({
        title: derivePlanTitle(text),
        destination_city: PLACEHOLDER_CITY,
      })
      setOpen(false)
      navigate(`/plans/${data.data.id}/edit`, { state: { openAI: true, initialPrompt: text } })
    } catch {
      showToast('创建失败，请重试', 'error')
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
          spawnRipple(e)
          setOpen(true)
        }}
        style={{
          position: 'fixed', bottom: 88, right: 24, zIndex: 55,
          width: 56, height: 56, borderRadius: '50%', border: 'none', cursor: 'pointer',
          overflow: 'hidden', // required for spawnRipple
          background: 'radial-gradient(120% 120% at 30% 25%, color-mix(in srgb, var(--primary) 82%, #fff 18%), var(--primary) 58%, color-mix(in srgb, var(--primary) 72%, #000 28%))',
          color: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 12px 26px -8px color-mix(in srgb, var(--primary) 58%, transparent), inset 0 1px 0 rgba(255,255,255,0.22)',
        }}
      >
        <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v3m0 12v3m9-9h-3M6 12H3m13.5-6.5-2 2m-5 5-2 2m0-9 2 2m5 5 2 2" />
        </svg>
      </button>
      {open && <AgentSheet onSubmit={handleSubmit} onClose={() => setOpen(false)} submitting={submitting} />}
    </>
  )
}
