import { useState, useRef, useCallback } from 'react'
import type { PlanPoint } from '../api/points'
import type { WeatherData } from '../api/weather'
import type { PopoverContent } from '../components/MapPopover'

export interface PopoverPosition {
  x: number
  y: number
}

export interface WeatherPopoverState {
  point: PlanPoint
  data: WeatherData
  x: number
  y: number
}

interface UsePopoverStateReturn {
  popover: (PopoverContent & PopoverPosition) | null
  weatherPopover: WeatherPopoverState | null
  setWeatherPopover: (state: WeatherPopoverState | null) => void
  openPopover: (p: (PopoverContent & PopoverPosition) | null) => void
  updatePopover: (updater: (prev: (PopoverContent & PopoverPosition) | null) => (PopoverContent & PopoverPosition) | null) => void
  closeWeatherPopover: () => void
  markOverlayClicked: () => void
  isOverlayRecentlyClicked: (thresholdMs?: number) => boolean
}

export function usePopoverState(): UsePopoverStateReturn {
  const [popover, setPopover] = useState<(PopoverContent & PopoverPosition) | null>(null)
  const [weatherPopover, setWeatherPopover] = useState<WeatherPopoverState | null>(null)

  const popoverRef = useRef(popover)
  popoverRef.current = popover
  const weatherPopoverRef = useRef(weatherPopover)
  weatherPopoverRef.current = weatherPopover
  const overlayClickedAt = useRef(0)

  const markOverlayClicked = useCallback(() => {
    overlayClickedAt.current = Date.now()
  }, [])

  const isOverlayRecentlyClicked = useCallback((thresholdMs = 300) => {
    return Date.now() - overlayClickedAt.current < thresholdMs
  }, [])

  const openPopover = useCallback((p: (PopoverContent & PopoverPosition) | null) => {
    if (!p && popoverRef.current) overlayClickedAt.current = Date.now()
    popoverRef.current = p
    setPopover(p)
  }, [])

  const updatePopover = useCallback((updater: (prev: (PopoverContent & PopoverPosition) | null) => (PopoverContent & PopoverPosition) | null) => {
    setPopover(prev => {
      const next = updater(prev)
      popoverRef.current = next
      return next
    })
  }, [])

  const closeWeatherPopover = useCallback(() => {
    if (weatherPopoverRef.current) overlayClickedAt.current = Date.now()
    weatherPopoverRef.current = null
    setWeatherPopover(null)
  }, [])

  return {
    popover,
    weatherPopover,
    setWeatherPopover,
    openPopover,
    updatePopover,
    closeWeatherPopover,
    markOverlayClicked,
    isOverlayRecentlyClicked,
  }
}
