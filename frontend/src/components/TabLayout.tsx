import { Outlet, useLocation } from 'react-router-dom'
import TabBar from './TabBar'
import AgentFab from './AgentFab'

// Persistent chrome for the bottom-tab section (规划 / 我的). Mounting TabBar here —
// instead of inside each page — keeps a single instance alive across tab switches, so
// the sliding-pill and icon-bounce transitions have a "from" state to animate from.
// AgentFab lives here too so the agent launcher is global (present on every tab) and
// pinned to the corner, decoupled from the tab pill.
export default function TabLayout() {
  const { pathname } = useLocation()
  const hasDedicatedAgentEntry = pathname === '/plans'

  return (
    <>
      <Outlet />
      {!hasDedicatedAgentEntry && <AgentFab />}
      <TabBar />
    </>
  )
}
