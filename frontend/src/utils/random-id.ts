/** Generate a random v4 UUID.
 *
 * `crypto.randomUUID()` only exists in secure contexts (HTTPS or localhost), so
 * it is `undefined` when the app is served over plain HTTP on a LAN IP. Fall
 * back to `crypto.getRandomValues`, then to `Math.random`, so op IDs still get
 * generated everywhere. */
export function randomId(): string {
  const cryptoObj: Crypto | undefined =
    typeof crypto !== 'undefined' ? crypto : undefined

  if (typeof cryptoObj?.randomUUID === 'function') {
    return cryptoObj.randomUUID()
  }

  const bytes = new Uint8Array(16)
  if (typeof cryptoObj?.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }

  // Set the version (4) and variant (10xx) bits per RFC 4122.
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex
    .slice(6, 8)
    .join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`
}
