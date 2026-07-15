// Theme config — the single source of truth for every color combination.
//
// One palette (Claude), two modes (明 / 暗). Components never reference a color by
// name; they use the semantic CSS vars below. theme.ts injects the active mode's
// tokens onto :root; the color-mix-derived tints in index.css recompute for free.

export type Mode = 'light' | 'dark'
export type PaletteId = 'claude'

/** The semantic color roles. Each mode provides one full set. */
export interface ColorTokens {
  primary: string
  primaryHover: string
  accent: string
  accentHover: string
  info: string
  infoHover: string
  bg: string
  surface: string
  surfaceBright: string
  text: string
  textMuted: string
  textFaint: string
  border: string
  btnSolid: string
  btnSolidFg: string
  surfaceDark: string
  surfaceDarkElev: string
  onDark: string
  onDarkSoft: string
  success: string
  error: string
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
  surfaceBright: '--surface-bright',
  text: '--text',
  textMuted: '--text-muted',
  textFaint: '--text-faint',
  border: '--border',
  btnSolid: '--btn-solid',
  btnSolidFg: '--btn-solid-fg',
  surfaceDark: '--surface-dark',
  surfaceDarkElev: '--surface-dark-elev',
  onDark: '--on-dark',
  onDarkSoft: '--on-dark-soft',
  success: '--success',
  error: '--error',
  shadow: '--shadow',
}

export const palettes: Record<PaletteId, Palette> = {
  // Claude — 暖 ivory 画布 · 珊瑚 clay 强调 · 近黑 slate 主按钮 · 深色产品面。
  // 校正自 anthropic.com 实测 token（clay #d97757 / slate #141413 / ivory #faf9f5）。
  claude: {
    id: 'claude',
    name: 'Claude',
    light: {
      primary: '#d97757', // clay — 品牌 / 激活 / 链接 / Live
      primaryHover: '#c6613f',
      accent: '#5db8a6', // teal — 次要强调
      accentHover: '#4aa392',
      info: '#6a97c2',
      infoHover: '#89b2d8',
      bg: '#faf9f5', // ivory canvas — 页面地板
      surface: '#f3efe7', // 卡片 / 面板（比地板略暖深）
      surfaceBright: '#fffdf8', // 输入 / 抬升 sheet
      text: '#141413', // 墨
      textMuted: '#6c6a64',
      textFaint: '#b0aea5',
      border: 'rgba(20, 20, 19, 0.1)', // 发丝线 = 墨 @10%
      btnSolid: '#141413', // 主按钮底 — 近黑 slate
      btnSolidFg: '#faf9f5', // 主按钮字
      surfaceDark: '#1a1917', // 深色产品面（旅程卡 / 地图 hero）
      surfaceDarkElev: '#242320', // 深色面内抬升块
      onDark: '#faf9f5',
      onDarkSoft: '#a09d96',
      success: '#5db872',
      error: '#c64545',
      shadow: 'rgba(20, 20, 19, 0.1)',
    },
    dark: {
      primary: '#e0876a',
      primaryHover: '#eda085',
      accent: '#6fcdb9',
      accentHover: '#8ad9c8',
      info: '#89b2d8',
      infoHover: '#a9c8e6',
      bg: '#141310',
      surface: '#211f1b',
      surfaceBright: '#2a2723',
      text: '#f0ede3',
      textMuted: '#ada597',
      textFaint: '#6b6357',
      border: 'rgba(240, 237, 227, 0.12)',
      btnSolid: '#f0ede3', // 暗态主按钮反相为亮 ink
      btnSolidFg: '#1a1917',
      surfaceDark: '#26241f', // 略亮于 bg，使深色卡在暗态仍可辨
      surfaceDarkElev: '#332f29',
      onDark: '#faf9f5',
      onDarkSoft: '#a09d96',
      success: '#6fc87f',
      error: '#e07070',
      shadow: 'rgba(0, 0, 0, 0.5)',
    },
  },
}

/** Stable order for any picker (single entry now). */
export const paletteList: Palette[] = [palettes.claude]

export const DEFAULT_PALETTE: PaletteId = 'claude'

export function isPaletteId(v: unknown): v is PaletteId {
  return v === 'claude'
}

export function tokensFor(palette: PaletteId, mode: Mode): ColorTokens {
  return palettes[palette][mode]
}
