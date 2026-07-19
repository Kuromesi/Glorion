import type { ReactNode } from 'react'
import AppSheet from './AppSheet'

interface MobileAISheetProps {
  isOpen: boolean
  onClose: () => void
  children: ReactNode
}

// The plan-editor mobile AI sheet is the shared AppSheet in its non-modal, draggable mode,
// anchored above the editor's bottom nav so the map/itinerary stay visible behind it.
// It carries no chrome of its own — AIChatPanel supplies the content.
export default function MobileAISheet({ isOpen, onClose, children }: MobileAISheetProps) {
  return (
    <AppSheet
      open={isOpen}
      onClose={onClose}
      draggable
      keepMounted
      bottomOffset="calc(var(--editor-nav-h) + 12px + env(safe-area-inset-bottom))"
    >
      {children}
    </AppSheet>
  )
}
