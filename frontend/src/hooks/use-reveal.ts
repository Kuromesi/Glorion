// Editorial reveal — the Anthropic scroll-in language, shared across pages.
//
// Attach the returned ref to a container; when it scrolls into view the hook adds
// `.in`, and every descendant marked `data-reveal` (or `.reveal-word`) transitions
// up + in with the `--ease-reveal` curve. Stagger via inline `--i` (blocks) or the
// `--wi` set by splitWords() (per-character). CSS lives in index.css.
import { useEffect, useRef } from 'react'

interface RevealOptions {
  /** Fraction of the container visible before revealing. */
  threshold?: number
  /** Reveal immediately on mount instead of waiting for intersection. */
  immediate?: boolean
}

export function useReveal<T extends HTMLElement = HTMLDivElement>({
  threshold = 0.12,
  immediate = false,
}: RevealOptions = {}) {
  const ref = useRef<T>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    if (immediate || typeof IntersectionObserver === 'undefined') {
      el.classList.add('in')
      return
    }

    const io = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('in')
            io.unobserve(entry.target)
          }
        }
      },
      { threshold },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [threshold, immediate])

  return ref
}

/**
 * Split a string into per-character spans for a serif-headline word reveal.
 * Returns render-ready parts; consume with `splitWords(text).map(...)` in JSX.
 * `start` offsets the stagger index so a second line continues the first's rhythm.
 */
export function splitWords(text: string, start = 0): { ch: string; wi: number }[] {
  return [...text].map((ch, i) => ({ ch, wi: start + i }))
}
