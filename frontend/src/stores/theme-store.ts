import { create } from 'zustand'
import { getStoredTheme, setTheme } from '../utils/theme'
import type { Mode, PaletteId } from '../utils/themes'

interface ThemeState {
  palette: PaletteId
  mode: Mode
  setPalette: (palette: PaletteId) => void
  setMode: (mode: Mode) => void
  toggleMode: () => void
}

// initTheme() has already applied the stored selection before first paint; here we
// just seed the reactive store from the same source so the picker stays in sync.
export const useThemeStore = create<ThemeState>((set, get) => ({
  ...getStoredTheme(),
  setPalette: palette => {
    setTheme({ palette, mode: get().mode })
    set({ palette })
  },
  setMode: mode => {
    setTheme({ palette: get().palette, mode })
    set({ mode })
  },
  toggleMode: () => {
    const mode: Mode = get().mode === 'dark' ? 'light' : 'dark'
    setTheme({ palette: get().palette, mode })
    set({ mode })
  },
}))
