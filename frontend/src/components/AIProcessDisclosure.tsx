import { useState } from 'react'

interface Props {
  activeLabel: string | null
  completedSteps: string[]
  elapsedSeconds: number | null
  isComplete: boolean
}

export default function AIProcessDisclosure({ activeLabel, completedSteps, elapsedSeconds, isComplete }: Props) {
  const [expanded, setExpanded] = useState(false)
  const hasCompletedSteps = completedSteps.length > 0

  if (!activeLabel && !isComplete) return null

  if (isComplete) {
    if (!hasCompletedSteps) return null
    return (
      <div className="ai-process ai-process--complete">
        <button
          type="button"
          className="ai-process__summary"
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
            <circle cx="8" cy="8" r="6" />
            <path d="m5 8 2 2 4-4" />
          </svg>
          <span>
            已完成 {completedSteps.length} 个步骤
            {elapsedSeconds != null ? ` · ${elapsedSeconds} 秒` : ''}
          </span>
          <svg
            className={expanded ? 'ai-process__chevron ai-process__chevron--expanded' : 'ai-process__chevron'}
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <path d="m5 6 3 3 3-3" />
          </svg>
        </button>
        {expanded ? <CompletedSteps steps={completedSteps} /> : null}
      </div>
    )
  }

  return (
    <div className="ai-process ai-process--live" role="status" aria-live="polite">
      <div className="ai-process__active">
        <span className="ai-process__orb" aria-hidden="true" />
        <span>{activeLabel}</span>
      </div>
      {hasCompletedSteps ? (
        <>
          <button
            type="button"
            className="ai-process__toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded(value => !value)}
          >
            {expanded ? '收起已完成步骤' : `查看已完成的 ${completedSteps.length} 个步骤`}
            <svg
              className={expanded ? 'ai-process__chevron ai-process__chevron--expanded' : 'ai-process__chevron'}
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden="true"
            >
              <path d="m5 6 3 3 3-3" />
            </svg>
          </button>
          {expanded ? <CompletedSteps steps={completedSteps} /> : null}
        </>
      ) : null}
    </div>
  )
}

function CompletedSteps({ steps }: { steps: string[] }) {
  return (
    <ol className="ai-process__steps">
      {steps.map((step, index) => (
        <li key={`${step}-${index}`}>
          <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7">
            <circle cx="8" cy="8" r="6" />
            <path d="m5 8 2 2 4-4" />
          </svg>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  )
}
