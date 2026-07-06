import { useState, useCallback } from 'react'
import { pointsApi } from '../api/points'
import { connectionsApi } from '../api/connections'
import type { AiPlanOption, PendingAiPoint } from '../api/ai'
import type { PlanPoint, CreatePointRequest } from '../api/points'
import type { TripPlan } from '../types/api'
import type { MapConnection } from '../utils/constants'
import type { PendingAiMapPoint } from './use-map-overlays'
import type { PopoverContent } from '../components/MapPopover'
import { optionalText, optionalNumber } from '../utils/optional-helpers'
import { buildDayChainConnections } from '../utils/plan-connections'

interface UseAiPlanWorkflowParams {
  id: string | undefined
  plan: TripPlan | null
  setPoints: React.Dispatch<React.SetStateAction<PlanPoint[]>>
  setConnections: React.Dispatch<React.SetStateAction<MapConnection[]>>
  setSaving: (saving: boolean) => void
  flashSaving: () => void
  showToast: (message: string, type: 'success' | 'error') => void
  openPopover: (content: (PopoverContent & { x: number; y: number }) | null) => void
  closeWeatherPopover: () => void
}

interface UseAiPlanWorkflowReturn {
  pendingAiPoints: PendingAiMapPoint[]
  setPendingAiPoints: (updater: (prev: PendingAiMapPoint[]) => PendingAiMapPoint[]) => void
  previewPlanOption: AiPlanOption | null
  setPreviewPlanOption: (option: AiPlanOption | null) => void
  previewLocked: boolean
  setPreviewLocked: (locked: boolean) => void
  adoptTarget: AiPlanOption | null
  setAdoptTarget: (target: AiPlanOption | null) => void
  adoptedPlanOptionId: string | null
  handleAiPendingPoints: (incomingPoints: PendingAiPoint[]) => void
  handlePreviewPlanOption: (option: AiPlanOption, locked: boolean) => void
  handleAdoptPlanOption: (option: AiPlanOption) => void
  confirmAdoptPlan: () => Promise<void>
}

export function useAiPlanWorkflow({
  id,
  plan,
  setPoints,
  setConnections,
  setSaving,
  flashSaving,
  showToast,
  openPopover,
  closeWeatherPopover,
}: UseAiPlanWorkflowParams): UseAiPlanWorkflowReturn {
  const [pendingAiPoints, setPendingAiPoints] = useState<PendingAiMapPoint[]>([])
  const [previewPlanOption, setPreviewPlanOption] = useState<AiPlanOption | null>(null)
  const [previewLocked, setPreviewLocked] = useState(false)
  const [adoptTarget, setAdoptTarget] = useState<AiPlanOption | null>(null)
  const [adoptedPlanOptionId, setAdoptedPlanOptionId] = useState<string | null>(null)

  const handleAiPendingPoints = useCallback(
    (incomingPoints: PendingAiPoint[]) => {
      if (incomingPoints.length === 0) return
      openPopover(null)
      closeWeatherPopover()
      setPendingAiPoints(prev => {
        const existingKeys = new Set(
          prev.map(
            point => point.amap_poi_id || `${point.name}:${point.longitude.toFixed(5)}:${point.latitude.toFixed(5)}`,
          ),
        )
        const nextPoints = incomingPoints
          .filter(point => Number.isFinite(point.longitude) && Number.isFinite(point.latitude))
          .filter(point => {
            const key = point.amap_poi_id || `${point.name}:${point.longitude.toFixed(5)}:${point.latitude.toFixed(5)}`
            if (existingKeys.has(key)) return false
            existingKeys.add(key)
            return true
          })
          .map((point, index) => ({
            ...point,
            clientId: crypto.randomUUID?.() ?? `ai-point-${Date.now()}-${index}`,
          }))
        return [...prev, ...nextPoints]
      })
      showToast('AI 已在地图上标出候选地点', 'success')
    },
    [closeWeatherPopover, openPopover, showToast],
  )

  const handlePreviewPlanOption = useCallback(
    (option: AiPlanOption, locked: boolean) => {
      openPopover(null)
      closeWeatherPopover()
      setPreviewPlanOption(option)
      setPreviewLocked(locked)
    },
    [closeWeatherPopover, openPopover],
  )

  const handleAdoptPlanOption = useCallback((option: AiPlanOption) => {
    setAdoptTarget(option)
  }, [])

  const confirmAdoptPlan = useCallback(async () => {
    if (!id || !adoptTarget) return
    const reqs: CreatePointRequest[] = adoptTarget.points.map(point => ({
      day_index: point.day_index || 1,
      name: point.name,
      address: optionalText(point.address),
      amap_poi_id: optionalText(point.amap_poi_id),
      city: optionalText(point.city ?? plan?.destination_city),
      longitude: point.longitude,
      latitude: point.latitude,
      stay_minutes: optionalNumber(point.stay_minutes),
      note: optionalText(point.note),
    }))
    setSaving(true)
    try {
      const { data } = await pointsApi.createBatch(id, reqs)
      const { created, skipped_duplicates: skipped } = data.data
      setPoints(prev => [...prev, ...created])

      // Persist the previewed route line: chain each day's created points in order with walking
      // connections. The preview draws one polyline through all points, but we scope connections
      // per day_index so multi-day plans don't get a cross-day segment.
      const connReqs = buildDayChainConnections(created)
      const connResults = await Promise.allSettled(connReqs.map(req => connectionsApi.create(id, req)))
      const createdConns: MapConnection[] = []
      let connFailed = 0
      for (const result of connResults) {
        if (result.status === 'fulfilled') {
          const c = result.value.data.data
          createdConns.push({ id: c.id, fromId: c.from_point_id, toId: c.to_point_id, mode: c.mode })
        } else {
          connFailed += 1
        }
      }
      if (createdConns.length > 0) setConnections(prev => [...prev, ...createdConns])

      setAdoptedPlanOptionId(adoptTarget.id)
      setPreviewPlanOption(null)
      setAdoptTarget(null)
      const pointMsg =
        skipped > 0 ? `已写入 ${created.length} 个点位，跳过 ${skipped} 个重复` : `已写入 ${created.length} 个点位`
      const connMsg = createdConns.length > 0 ? `、${createdConns.length} 条连线` : ''
      showToast(pointMsg + connMsg, 'success')
      if (connFailed > 0) showToast(`${connFailed} 条连线创建失败`, 'error')
      flashSaving()
    } catch {
      showToast('采用方案失败，请重试', 'error')
      setSaving(false)
    }
  }, [id, adoptTarget, plan?.destination_city, setPoints, setConnections, setSaving, flashSaving, showToast])

  return {
    pendingAiPoints,
    setPendingAiPoints,
    previewPlanOption,
    setPreviewPlanOption,
    previewLocked,
    setPreviewLocked,
    adoptTarget,
    setAdoptTarget,
    adoptedPlanOptionId,
    handleAiPendingPoints,
    handlePreviewPlanOption,
    handleAdoptPlanOption,
    confirmAdoptPlan,
  }
}
