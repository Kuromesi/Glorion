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
        <svg width="24" height="24" viewBox="0 0 24 24" fill="#fff">
          <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z" />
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
