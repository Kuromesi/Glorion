// Light/dark theme, persisted to localStorage and reflected on <html data-theme>.
// The dark token set already exists in index.css ([data-theme='dark']); this just toggles it.
export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'theme'

export function getStoredTheme(): Theme {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved === 'light' || saved === 'dark') return saved
  // Fall back to the OS preference on first run.
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme)
}

export function setTheme(theme: Theme): void {
  localStorage.setItem(STORAGE_KEY, theme)
  applyTheme(theme)
}

// Call once at startup, before first paint, to avoid a flash.
export function initTheme(): void {
  applyTheme(getStoredTheme())
}
