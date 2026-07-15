import type { CSSProperties } from 'react'
import { splitWords } from '../hooks/use-reveal'

interface RevealTextProps {
  /** The text to reveal character-by-character. */
  text: string
  /** Stagger offset so a second line continues the first line's rhythm. */
  start?: number
  className?: string
}

/**
 * Serif-headline reveal: renders each character as a `.reveal-word` span that rises
 * into place once an ancestor gains `.in` (see useReveal). Whitespace is preserved.
 */
export default function RevealText({ text, start = 0, className }: RevealTextProps) {
  return (
    <span className={className} aria-label={text}>
      {splitWords(text, start).map(({ ch, wi }, i) => (
        <span
          key={i}
          className="reveal-word"
          style={{ '--wi': wi } as CSSProperties}
          aria-hidden={ch === ' '}
        >
          {ch === ' ' ? ' ' : ch}
        </span>
      ))}
    </span>
  )
}
