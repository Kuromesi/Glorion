/** Copy `text` to the clipboard, returning whether it succeeded.
 *
 * `navigator.clipboard` only exists in secure contexts (HTTPS or localhost), so
 * it is `undefined` when the app is served over plain HTTP. Fall back to the
 * legacy `document.execCommand('copy')` path (a hidden textarea + selection) so
 * "copy link" still works there. Both paths must run from a user gesture, which
 * every caller already is (onClick handlers). */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to the legacy path (e.g. permission denied, or a browser
      // that exposes the API but rejects it outside a secure context).
    }
  }

  return legacyCopy(text)
}

function legacyCopy(text: string): boolean {
  if (typeof document === 'undefined') return false

  const textarea = document.createElement('textarea')
  textarea.value = text
  // Keep it out of view and out of the layout / scroll position.
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.top = '-9999px'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)

  try {
    textarea.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    document.body.removeChild(textarea)
  }
}
