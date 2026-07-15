import { spawnGlowPulse } from '../utils/ripple'
import { useAgentLaunch } from '../hooks/use-agent-launch'
import AgentSheet from './AgentSheet'

export default function AgentFab() {
  const { open, setOpen, openSheet, submit, submitting, error } = useAgentLaunch()

  return (
    <>
      <button
        aria-label="打开 Glorion 规划搭档"
        className="agent-fab"
        onClick={e => {
          spawnGlowPulse(e)
          openSheet()
        }}
      >
        <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v3m0 12v3m9-9h-3M6 12H3m13.5-6.5-2 2m-5 5-2 2m0-9 2 2m5 5 2 2" />
        </svg>
      </button>
      {open && (
        <AgentSheet
          onSubmit={submit}
          onClose={() => setOpen(false)}
          submitting={submitting}
          error={error}
        />
      )}
    </>
  )
}
