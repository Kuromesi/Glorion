// Theme runtime: applies a { palette, mode } selection by injecting the palette's
// semantic tokens as CSS custom properties on :root. The color-mix-derived tokens in
// index.css recompute automatically because documentElement IS :root.
//
// Colors themselves live in themes.ts (the source of truth).
import {
  DEFAULT_PALETTE,
  TOKEN_CSS_VARS,
  isPaletteId,
  palettes,
  tokensFor,
  type ColorTokens,
  type Mode,
  type PaletteId,
} from './themes'

const PALETTE_KEY = 'theme-palette'
const MODE_KEY = 'theme-mode'
const LEGACY_KEY = 'theme' // old 'light' | 'dark' value

export interface ThemeSelection {
  palette: PaletteId
  mode: Mode
}

function prefersDark(): boolean {
  return !!window.matchMedia?.('(prefers-color-scheme: dark)').matches
}

export function getStoredTheme(): ThemeSelection {
  const savedPalette = localStorage.getItem(PALETTE_KEY)
  const savedMode = localStorage.getItem(MODE_KEY)

  const palette: PaletteId = isPaletteId(savedPalette) ? savedPalette : DEFAULT_PALETTE

  let mode: Mode
  if (savedMode === 'light' || savedMode === 'dark') {
    mode = savedMode
  } else {
    // Migrate the legacy single-key theme, else fall back to the OS preference.
    const legacy = localStorage.getItem(LEGACY_KEY)
    mode = legacy === 'light' || legacy === 'dark' ? legacy : prefersDark() ? 'dark' : 'light'
  }

  return { palette, mode }
}

export function applyTheme({ palette, mode }: ThemeSelection): void {
  const root = document.documentElement
  const tokens = tokensFor(palette, mode)
  for (const key of Object.keys(tokens) as (keyof ColorTokens)[]) {
    root.style.setProperty(TOKEN_CSS_VARS[key], tokens[key])
  }
  // Kept for any CSS/attribute selectors and for quick DOM inspection.
  root.setAttribute('data-theme', mode)
  root.setAttribute('data-palette', palette)
}

export function setTheme(selection: ThemeSelection): void {
  localStorage.setItem(PALETTE_KEY, selection.palette)
  localStorage.setItem(MODE_KEY, selection.mode)
  localStorage.removeItem(LEGACY_KEY)
  applyTheme(selection)
}

/**
 * Resolved hex tokens for the currently stored theme. For JS consumers that can't use
 * CSS variables — notably AMap vector overlays (canvas/SVG), which need real color values.
 */
export function getActiveColors(): ColorTokens {
  const { palette, mode } = getStoredTheme()
  return palettes[palette][mode]
}

// Call once at startup, before first paint, to avoid a flash.
export function initTheme(): void {
  applyTheme(getStoredTheme())
}
