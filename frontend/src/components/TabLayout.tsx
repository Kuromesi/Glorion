import { Outlet } from 'react-router-dom'
import TabBar from './TabBar'
import AgentFab from './AgentFab'
import './TabLayout.css'

// Persistent chrome for the bottom-tab section (规划 / 我的). Mounting TabBar here —
// instead of inside each page — keeps a single instance alive across tab switches, so
// the sliding-pill and icon-bounce transitions have a "from" state to animate from.
// AgentFab lives here too so the agent launcher is global (present on every tab) and
// pinned to the corner, decoupled from the tab pill.
export default function TabLayout() {
  return (
    <div className="tab-layout">
      <div className="tab-layout__content">
        <Outlet />
      </div>
      <AgentFab />
      <TabBar />
    </div>
  )
}
