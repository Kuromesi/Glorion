import { Outlet } from 'react-router-dom'
import TabBar from './TabBar'

// Persistent chrome for the bottom-tab section (规划 / 我的). Mounting TabBar here —
// instead of inside each page — keeps a single instance alive across tab switches, so
// the sliding-pill and icon-bounce transitions have a "from" state to animate from.
// (Rendered per-page, each navigation remounts the bar already at its destination.)
export default function TabLayout() {
  return (
    <>
      <Outlet />
      <TabBar />
    </>
  )
}
