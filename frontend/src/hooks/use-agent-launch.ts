import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { plansApi } from '../api/plans'

/**
 * Shared "ask Glorion" launch flow, used by the global AgentFab and the Plans-page
 * AI entry. Opens a prompt sheet, then creates a placeholder plan and jumps to the
 * editor with the AI kicked off — the title is generated in the background there
 * (the model can take ~30s, too long to block on).
 */
export function useAgentLaunch() {
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()

  const openSheet = () => {
    setError(null)
    setOpen(true)
  }

  const submit = async (text: string) => {
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const { data } = await plansApi.create({ title: '新规划' })
      setOpen(false)
      navigate(`/plans/${data.data.id}/edit`, {
        state: { openAI: true, initialPrompt: text, generateTitle: true },
      })
    } catch {
      setError('创建失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  return { open, setOpen, openSheet, submit, submitting, error, setError }
}
