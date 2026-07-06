import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyTheme,
  getActiveColors,
  getStoredTheme,
  setTheme,
} from './theme'
import { palettes } from './themes'

// The project runs tests in the `node` environment (no jsdom), so we stub the
// minimal browser globals theme.ts touches: localStorage, window.matchMedia, and
// documentElement's style/attribute setters.
let store: Record<string, string>
let cssVars: Record<string, string>
let attrs: Record<string, string>

function stubEnv(prefersDark = false) {
  store = {}
  cssVars = {}
  attrs = {}
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = v
    },
    removeItem: (k: string) => {
      delete store[k]
    },
  })
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: prefersDark }),
  })
  vi.stubGlobal('document', {
    documentElement: {
      style: { setProperty: (k: string, v: string) => (cssVars[k] = v) },
      setAttribute: (k: string, v: string) => (attrs[k] = v),
    },
  })
}

beforeEach(() => stubEnv())
afterEach(() => vi.unstubAllGlobals())

describe('getStoredTheme', () => {
  it('defaults to warmth + OS light preference on first run', () => {
    expect(getStoredTheme()).toEqual({ palette: 'warmth', mode: 'light' })
  })

  it('honors the OS dark preference when nothing is stored', () => {
    stubEnv(true)
    expect(getStoredTheme()).toEqual({ palette: 'warmth', mode: 'dark' })
  })

  it('reads a saved palette + mode', () => {
    store['theme-palette'] = 'ocean'
    store['theme-mode'] = 'dark'
    expect(getStoredTheme()).toEqual({ palette: 'ocean', mode: 'dark' })
  })

  it('migrates the legacy `theme` key into mode, defaulting palette to warmth', () => {
    store['theme'] = 'dark'
    expect(getStoredTheme()).toEqual({ palette: 'warmth', mode: 'dark' })
  })

  it('falls back to warmth for an unknown palette id', () => {
    store['theme-palette'] = 'neon'
    store['theme-mode'] = 'light'
    expect(getStoredTheme().palette).toBe('warmth')
  })
})

describe('setTheme', () => {
  it('persists both keys and clears the legacy key', () => {
    store['theme'] = 'light'
    setTheme({ palette: 'sunset', mode: 'dark' })
    expect(store['theme-palette']).toBe('sunset')
    expect(store['theme-mode']).toBe('dark')
    expect('theme' in store).toBe(false)
  })
})

describe('applyTheme', () => {
  it('injects the palette tokens as CSS vars and sets data attributes', () => {
    applyTheme({ palette: 'ocean', mode: 'dark' })
    expect(cssVars['--primary']).toBe(palettes.ocean.dark.primary)
    expect(cssVars['--bg']).toBe(palettes.ocean.dark.bg)
    expect(cssVars['--text-muted']).toBe(palettes.ocean.dark.textMuted)
    expect(attrs['data-theme']).toBe('dark')
    expect(attrs['data-palette']).toBe('ocean')
  })
})

describe('getActiveColors', () => {
  it('returns the resolved token set for the stored theme', () => {
    store['theme-palette'] = 'sunset'
    store['theme-mode'] = 'light'
    expect(getActiveColors()).toEqual(palettes.sunset.light)
  })
})
