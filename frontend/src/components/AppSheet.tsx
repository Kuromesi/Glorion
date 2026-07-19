import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import './AppSheet.css'

// Shared bottom-sheet shell for every AI surface (home launcher + plan-editor chat).
// The two contexts differ only in behaviour, expressed as props:
//   • modal      → scrim + focus-trap + scroll-lock + click-outside + portal; centers as a
//                  dialog on desktop. (home — nothing lives behind it)
//   • draggable  → grip drags between half/full snaps + tap-to-toggle. (plan editor — the
//                  map/itinerary stays visible and interactive behind a non-modal sheet)
// Chrome (surface, radius, grip, open animation, safe-area) is identical in both, so the
// home and plan sheets can no longer drift apart.

export type SheetState = 'half' | 'full'

interface AppSheetProps {
  open: boolean
  onClose: () => void
  /** Scrim + focus-trap + scroll-lock + click-outside + portal; desktop-centered. */
  modal?: boolean
  /** Grip drags between half/full snaps with tap-to-toggle. */
  draggable?: boolean
  /**
   * Draggable mode only: when closed, keep the sheet mounted (hidden) instead of
   * unmounting it. Preserves the child's state across open/close — used by the plan
   * editor's AI sheet so reopening never re-sends the initial prompt, recreates the
   * conversation, or aborts an in-flight stream (matching the always-mounted desktop rail).
   */
  keepMounted?: boolean
  /** CSS length for the sheet's `bottom` anchor (draggable mode sits above a nav bar). */
  bottomOffset?: string
  /** id of the element naming the dialog (modal mode). */
  ariaLabelledBy?: string
  ariaLabel?: string
  /** id of the element describing the dialog (modal mode). */
  ariaDescribedBy?: string
  /** Pinned header row (e.g. mark + title + close). */
  header?: ReactNode
  /** Pinned footer row (e.g. composer). */
  footer?: ReactNode
  children: ReactNode
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'

// Snap thresholds as a fraction of the max (full) height. (The resting "half"
// height itself lives in AppSheet.css as `--half` = 0.64 of the available height.)
const FULL_SNAP = 0.78
const CLOSE_SNAP = 0.32
// Pointer travel under this (px) counts as a tap, not a drag.
const TAP_THRESHOLD = 8

export default function AppSheet({
  open,
  onClose,
  modal = false,
  draggable = false,
  keepMounted = false,
  bottomOffset,
  ariaLabelledBy,
  ariaLabel,
  ariaDescribedBy,
  header,
  footer,
  children,
}: AppSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)

  // ---- draggable snap state ----
  const [sheetState, setSheetState] = useState<SheetState>('half')
  const [isDragging, setIsDragging] = useState(false)
  const dragStartY = useRef(0)
  const dragDelta = useRef(0)
  const startHeight = useRef(0)
  const maxHeight = useRef(0)
  // Live drag height is written straight to the sheet's `--sheet-height` CSS var via rAF
  // (see writeDragHeight) rather than React state: a setState per pointermove reconciled
  // the whole chat message list every frame and janked the drag on mobile. `--sheet-height`
  // never appears in the React `style` prop, so React never clobbers these direct writes.
  const dragHeightRef = useRef(0)
  const rafId = useRef<number | null>(null)

  // Reset to the resting snap whenever a draggable sheet (re)opens.
  useEffect(() => {
    if (open && draggable) {
      setSheetState('half')
      setIsDragging(false)
      dragDelta.current = 0
    }
  }, [open, draggable])

  // Modal-only: lock body scroll, autofocus the composer (or first control), restore focus.
  useEffect(() => {
    if (!open || !modal) return
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const frame = requestAnimationFrame(() => {
      const root = sheetRef.current
      if (!root) return
      const preferred = root.querySelector<HTMLElement>('[data-autofocus]')
      ;(preferred ?? root.querySelector<HTMLElement>(FOCUSABLE_SELECTOR))?.focus()
    })
    return () => {
      cancelAnimationFrame(frame)
      document.body.style.overflow = previousOverflow
      restoreFocusRef.current?.focus()
    }
  }, [open, modal])

  // Non-modal sheets aren't focus-trapped, so Esc rides a window listener. Modal sheets
  // handle Esc in the dialog's own onKeyDown (below) to avoid a double onClose.
  useEffect(() => {
    if (!open || modal) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, modal, onClose])

  const toggleState = useCallback(() => {
    setSheetState(prev => (prev === 'full' ? 'half' : 'full'))
  }, [])

  // rAF-coalesced write of the live drag height. Runs at most once per frame regardless
  // of how many pointermove events fired, and touches only the DOM (no React render).
  const writeDragHeight = useCallback(() => {
    rafId.current = null
    sheetRef.current?.style.setProperty('--sheet-height', `${dragHeightRef.current}px`)
  }, [])

  const handlePointerDown = useCallback((e: PointerEvent) => {
    const rect = sheetRef.current?.getBoundingClientRect()
    if (!rect) return
    startHeight.current = rect.height
    // The sheet is bottom-anchored, so rect.bottom is the height it reaches when its top hits y=0.
    maxHeight.current = rect.bottom
    dragStartY.current = e.clientY
    dragDelta.current = 0
    // Seed the CSS var with the current height so the switch to the dragging class is seamless.
    dragHeightRef.current = rect.height
    sheetRef.current?.style.setProperty('--sheet-height', `${rect.height}px`)
    setIsDragging(true)
    e.currentTarget.setPointerCapture(e.pointerId)
  }, [])

  const handlePointerMove = useCallback(
    (e: PointerEvent) => {
      if (!isDragging) return
      const delta = e.clientY - dragStartY.current // dragging down is positive
      dragDelta.current = delta
      dragHeightRef.current = Math.max(0, Math.min(maxHeight.current, startHeight.current - delta))
      if (rafId.current == null) rafId.current = requestAnimationFrame(writeDragHeight)
    },
    [isDragging, writeDragHeight],
  )

  const endDrag = useCallback(() => {
    if (!isDragging) return
    if (rafId.current != null) {
      cancelAnimationFrame(rafId.current)
      rafId.current = null
    }
    setIsDragging(false)
    // Negligible travel → treat as a tap on the handle and toggle.
    if (Math.abs(dragDelta.current) < TAP_THRESHOLD) {
      toggleState()
      dragDelta.current = 0
      return
    }
    const max = maxHeight.current || 1
    const ratio = dragHeightRef.current / max
    if (ratio <= CLOSE_SNAP) onClose()
    else if (ratio >= FULL_SNAP) setSheetState('full')
    else setSheetState('half')
    dragDelta.current = 0
  }, [isDragging, onClose, toggleState])

  // Cancel any pending drag frame if the sheet unmounts mid-drag.
  useEffect(() => () => {
    if (rafId.current != null) cancelAnimationFrame(rafId.current)
  }, [])

  const handleGripKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        toggleState()
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSheetState('full')
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        if (sheetState === 'full') setSheetState('half')
        else onClose()
      }
    },
    [toggleState, sheetState, onClose],
  )

  // Modal focus-trap + Esc.
  const handleDialogKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab') return
      const focusable = Array.from(sheetRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? [])
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    },
    [onClose],
  )

  // Normally unmount when closed. In keepMounted draggable mode we instead render the sheet
  // hidden (display:none) so the child component — and all its state — survives a close.
  const renderHidden = !open && keepMounted && draggable
  if (!open && !renderHidden) return null

  const className = [
    'app-sheet',
    modal && 'app-sheet--modal',
    draggable && 'app-sheet--draggable',
    draggable && `app-sheet--${sheetState}`,
    draggable && isDragging && 'app-sheet--dragging',
  ]
    .filter(Boolean)
    .join(' ')

  // `--sheet-height` is intentionally absent here — it's written straight to the node
  // during a drag (writeDragHeight). Keeping it out of the React style prop means React
  // never diffs or clears it, so the direct DOM writes survive between renders.
  const style: CSSProperties = bottomOffset ? ({ '--sheet-bottom': bottomOffset } as CSSProperties) : {}

  const gripInteractive = draggable
    ? {
        role: 'button' as const,
        tabIndex: 0,
        'aria-label': sheetState === 'full' ? '收起助手至半屏' : '展开助手至全屏',
        onPointerDown: handlePointerDown,
        onPointerMove: handlePointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        onKeyDown: handleGripKeyDown,
      }
    : {}

  const sheet = (
    <div
      ref={sheetRef}
      role={modal || ariaLabelledBy || ariaLabel ? 'dialog' : undefined}
      aria-modal={modal ? true : undefined}
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      className={className}
      style={style}
      hidden={renderHidden}
      onKeyDown={modal ? handleDialogKeyDown : undefined}
    >
      <div className="app-sheet__grip-zone" {...gripInteractive}>
        <span className="app-sheet__grip" aria-hidden="true" />
      </div>
      {header ? <div className="app-sheet__header">{header}</div> : null}
      <div className="app-sheet__content">{children}</div>
      {footer ? <div className="app-sheet__footer">{footer}</div> : null}
    </div>
  )

  if (!modal) return sheet

  return createPortal(
    <div
      className="app-sheet__scrim"
      onMouseDown={event => event.target === event.currentTarget && onClose()}
    >
      {sheet}
    </div>,
    document.body,
  )
}
