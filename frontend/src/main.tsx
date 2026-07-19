import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import gsap from 'gsap'
import App from './App'
import './index.css'
import { initTheme } from './utils/theme'

initTheme()

const mm = gsap.matchMedia()
mm.add('(prefers-reduced-motion: reduce)', () => {
  // Every tween in the app passes an explicit `duration`, so gsap.defaults({duration:0})
  // never applied and reduced-motion was silently ignored. Collapsing the global
  // timeline's timeScale makes ALL GSAP motion (present and future tweens) resolve within
  // a single frame — the one reliable global kill switch that doesn't touch every useGSAP.
  gsap.globalTimeline.timeScale(200)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
