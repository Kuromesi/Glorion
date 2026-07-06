// Theme config — the single source of truth for every color combination.
//
// Two dimensions: palette (配色) × mode (明暗). Components never reference a color
// by name; they use the semantic CSS vars below. Adding a new palette = add one
// entry to `palettes`; the Settings picker and everything else pick it up.

export type Mode = 'light' | 'dark'
export type PaletteId = 'warmth' | 'ocean' | 'sunset'

/** The semantic color roles. Each palette provides one set per mode. */
export interface ColorTokens {
  primary: string
  primaryHover: string
  accent: string
  accentHover: string
  info: string
  infoHover: string
  bg: string
  surface: string
  text: string
  textMuted: string
  textFaint: string
  border: string
  shadow: string
}

export interface Palette {
  id: PaletteId
  name: string
  light: ColorTokens
  dark: ColorTokens
}

/** camelCase token key → CSS custom property name. */
export const TOKEN_CSS_VARS: Record<keyof ColorTokens, string> = {
  primary: '--primary',
  primaryHover: '--primary-hover',
  accent: '--accent',
  accentHover: '--accent-hover',
  info: '--info',
  infoHover: '--info-hover',
  bg: '--bg',
  surface: '--surface',
  text: '--text',
  textMuted: '--text-muted',
  textFaint: '--text-faint',
  border: '--border',
  shadow: '--shadow',
}

export const palettes: Record<PaletteId, Palette> = {
  // 暖纸 — the original warm-paper identity (forest / coral / sky).
  warmth: {
    id: 'warmth',
    name: '暖纸',
    light: {
      primary: '#1a5c4c',
      primaryHover: '#2a7a66',
      accent: '#e0654e',
      accentHover: '#ee8c77',
      info: '#4f9dad',
      infoHover: '#86c2cf',
      bg: '#f1ece1',
      surface: '#fffdf7',
      text: '#2a2622',
      textMuted: '#6d6659',
      textFaint: '#c3bcac',
      border: '#e6dfd1',
      shadow: 'rgba(74, 60, 40, 0.1)',
    },
    dark: {
      primary: '#4cc2a0',
      primaryHover: '#64d8b6',
      accent: '#fb8e76',
      accentHover: '#ffb2a2',
      info: '#78cadb',
      infoHover: '#a6dce8',
      bg: '#14120e',
      surface: '#211e18',
      text: '#f0ebe1',
      textMuted: '#ada597',
      textFaint: '#6b6357',
      border: '#38332c',
      shadow: 'rgba(0, 0, 0, 0.45)',
    },
  },

  // 海屿 — cool teal-blue primary, warm sand accent.
  ocean: {
    id: 'ocean',
    name: '海屿',
    light: {
      primary: '#0e7c86',
      primaryHover: '#1a97a2',
      accent: '#e0954a',
      accentHover: '#f0b06e',
      info: '#3a72b0',
      infoHover: '#7fa6d6',
      bg: '#eaeff1',
      surface: '#fbfdfe',
      text: '#1b2426',
      textMuted: '#5b6a6e',
      textFaint: '#b2bec1',
      border: '#d8e1e3',
      shadow: 'rgba(20, 40, 50, 0.1)',
    },
    dark: {
      primary: '#34c2cf',
      primaryHover: '#55d6e0',
      accent: '#f0a860',
      accentHover: '#f8c088',
      info: '#7aa2e8',
      infoHover: '#a6c2f2',
      bg: '#0c1417',
      surface: '#16232a',
      text: '#e6eef0',
      textMuted: '#94a4a8',
      textFaint: '#556367',
      border: '#2a383d',
      shadow: 'rgba(0, 0, 0, 0.5)',
    },
  },

  // 暮山 — plum/berry primary, gold accent, dusky.
  sunset: {
    id: 'sunset',
    name: '暮山',
    light: {
      primary: '#8e3b6b',
      primaryHover: '#ab4f84',
      accent: '#d99a2b',
      accentHover: '#ecb84f',
      info: '#7a6ea8',
      infoHover: '#a59cc9',
      bg: '#f4ebe9',
      surface: '#fffaf8',
      text: '#2e2226',
      textMuted: '#736069',
      textFaint: '#ccbdc0',
      border: '#ecdadc',
      shadow: 'rgba(80, 40, 55, 0.1)',
    },
    dark: {
      primary: '#e07aad',
      primaryHover: '#f098c2',
      accent: '#f0b74e',
      accentHover: '#f8cf7e',
      info: '#a99ae0',
      infoHover: '#c6badf',
      bg: '#171115',
      surface: '#241a22',
      text: '#f2e8ec',
      textMuted: '#b3a2ab',
      textFaint: '#6d5d67',
      border: '#3a2e37',
      shadow: 'rgba(0, 0, 0, 0.5)',
    },
  },
}

/** Stable order for the picker (default palette first). */
export const paletteList: Palette[] = [palettes.warmth, palettes.ocean, palettes.sunset]

export const DEFAULT_PALETTE: PaletteId = 'warmth'

export function isPaletteId(v: unknown): v is PaletteId {
  return v === 'warmth' || v === 'ocean' || v === 'sunset'
}

export function tokensFor(palette: PaletteId, mode: Mode): ColorTokens {
  return palettes[palette][mode]
}
