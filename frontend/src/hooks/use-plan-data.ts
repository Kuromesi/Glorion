import { useEffect, useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../components/toast-context'
import { plansApi } from '../api/plans'
import { pointsApi } from '../api/points'
import { connectionsApi } from '../api/connections'
import type { TripPlan } from '../types/api'
import type { PlanPoint } from '../api/points'
import type { MapConnection } from '../utils/constants'

interface UsePlanDataReturn {
  plan: TripPlan | null
  setPlan: (plan: TripPlan | null) => void
  points: PlanPoint[]
  setPoints: React.Dispatch<React.SetStateAction<PlanPoint[]>>
  connections: MapConnection[]
  setConnections: React.Dispatch<React.SetStateAction<MapConnection[]>>
  pointTypes: Record<string, string>
  setPointTypes: React.Dispatch<React.SetStateAction<Record<string, string>>>
  loading: boolean
  error: string | null
  reloadPoints: () => void
  reloadConnections: () => void
  reloadAll: () => void
}

export function usePlanData(planId: string | undefined): UsePlanDataReturn {
  const navigate = useNavigate()
  const { showToast } = useToast()

  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [points, setPoints] = useState<PlanPoint[]>([])
  const [connections, setConnections] = useState<MapConnection[]>([])
  const [pointTypes, setPointTypes] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadPlan = useCallback(async () => {
    if (!planId) return
    try {
      const { data } = await plansApi.get(planId)
      setPlan(data.data)
      setError(null)
    } catch (err) {
      showToast('规划加载失败', 'error')
      setError('规划加载失败')
      navigate('/plans')
    }
  }, [planId, showToast, navigate])

  const loadPoints = useCallback(async () => {
    if (!planId) return
    try {
      const { data } = await pointsApi.list(planId)
      setPoints(data.data)
      // Extract point types into a lookup map
      const types: Record<string, string> = {}
      data.data.forEach((point: PlanPoint) => {
        if (point.point_type) {
          types[point.id] = point.point_type
        }
      })
      setPointTypes(types)
      setError(null)
    } catch (err) {
      showToast('标点加载失败', 'error')
      setError('标点加载失败')
    }
  }, [planId, showToast])

  const loadConnections = useCallback(async () => {
    if (!planId) return
    try {
      const { data } = await connectionsApi.list(planId)
      const loaded: MapConnection[] = data.data.map((c: any) => ({
        id: c.id,
        fromId: c.from_point_id,
        toId: c.to_point_id,
        mode: c.mode,
      }))
      setConnections(loaded)
      setError(null)
    } catch (err) {
      showToast('连线加载失败', 'error')
      setError('连线加载失败')
    }
  }, [planId, showToast])

  const reloadPoints = useCallback(() => {
    loadPoints()
  }, [loadPoints])

  const reloadConnections = useCallback(() => {
    loadConnections()
  }, [loadConnections])

  const reloadAll = useCallback(() => {
    setLoading(true)
    Promise.all([loadPlan(), loadPoints(), loadConnections()]).finally(() => {
      setLoading(false)
    })
  }, [loadPlan, loadPoints, loadConnections])

  useEffect(() => {
    reloadAll()
  }, [reloadAll])

  return {
    plan,
    setPlan,
    points,
    setPoints,
    connections,
    setConnections,
    pointTypes,
    setPointTypes,
    loading,
    error,
    reloadPoints,
    reloadConnections,
    reloadAll,
  }
}
