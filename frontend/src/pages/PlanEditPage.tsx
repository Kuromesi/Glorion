import { useEffect, useState, useCallback, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { plansApi } from '../api/plans'
import { pointsApi, type PlanPoint, type CreatePointRequest, type UpdatePointRequest } from '../api/points'
import { connectionsApi } from '../api/connections'
import type { AiPlanOption, PendingAiPoint } from '../api/ai'
import { mapApi, type PlaceResult } from '../api/map'
import type { TripPlan } from '../types/api'
import { useAMap } from '../hooks/use-amap'
import { useMapOverlays } from '../hooks/use-map-overlays'
import { useWeatherOverlays } from '../hooks/use-weather-overlays'
import MapPopover, { type PopoverContent } from '../components/MapPopover'
import PointDetailSheet from '../components/PointDetailSheet'
import WeatherPopover from '../components/WeatherPopover'
import CityWeatherCard from '../components/CityWeatherCard'
import POIAddBubble from '../components/POIAddBubble'
import type { WeatherData } from '../api/weather'
import { type MapConnection, type RouteMode, type PointTypeKey } from '../utils/constants'
import { groupByDay } from '../utils/group-by-day'
import { amapTypeToPointType } from '../utils/poi-type'
import SearchPanel from '../components/SearchPanel'
import SharePanel from '../components/SharePanel'
import AIChatPanel from '../components/AIChatPanel'
import PlanDrawer from '../components/PlanDrawer'
import LocateButton from '../components/LocateButton'
import Modal from '../components/Modal'
import { useToast } from '../components/toast-context'

interface PendingMapPoint {
  longitude: number
  latitude: number
  city?: string
}

interface PendingAiMapPoint extends PendingAiPoint {
  clientId: string
}

const optionalText = (value: string | null | undefined) => value || undefined
const optionalNumber = (value: number | null | undefined) => value ?? undefined
const normalizePointName = (value: string) => value.replace(/\s+/g, '').toLowerCase()

const isDuplicateSavedPoint = (candidate: PendingAiPoint, savedPoint: PlanPoint) => {
  const candidatePoiId = candidate.amap_poi_id?.trim()
  const savedPoiId = savedPoint.amap_poi_id?.trim()
  if (candidatePoiId && savedPoiId && candidatePoiId === savedPoiId) return true
  return normalizePointName(candidate.name) === normalizePointName(savedPoint.name)
}

export default function PlanEditPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const planRef = useRef<TripPlan | null>(plan)
  useEffect(() => {
    planRef.current = plan
  }, [plan])
  const [points, setPoints] = useState<PlanPoint[]>([])
  const [showSearch, setShowSearch] = useState(false)
  const [showShare, setShowShare] = useState(false)
  const [showAI, setShowAI] = useState(false)
  const [showGuide, setShowGuide] = useState(() => localStorage.getItem('plan_edit_guide_seen') !== '1')
  const [pendingMapPoint, setPendingMapPoint] = useState<PendingMapPoint | null>(null)
  const [pendingAiPoints, setPendingAiPoints] = useState<PendingAiMapPoint[]>([])
  const [previewPlanOption, setPreviewPlanOption] = useState<AiPlanOption | null>(null)
  // Whether the currently-previewed plan group is locked (already adopted / conversation moved on),
  // reported by AIChatPanel so the top-bar adopt button can't bypass the in-chat lock.
  const [previewLocked, setPreviewLocked] = useState(false)
  const [adoptTarget, setAdoptTarget] = useState<AiPlanOption | null>(null)
  const [detailPoint, setDetailPoint] = useState<PlanPoint | null>(null)
  const [adoptedPlanOptionId, setAdoptedPlanOptionId] = useState<string | null>(null)
  const [newPointName, setNewPointName] = useState('')
  const [deletePointTarget, setDeletePointTarget] = useState<PlanPoint | null>(null)
  const [deleteDayTarget, setDeleteDayTarget] = useState<number | null>(null)
  const [deleteConnectionTarget, setDeleteConnectionTarget] = useState<string | null>(null)
  const [defaultDayIndex, setDefaultDayIndex] = useState(1)
  const [saving, setSaving] = useState(false)
  const flashSaving = () => {
    setSaving(true)
    setTimeout(() => setSaving(false), 500)
  }
  const [connections, setConnections] = useState<MapConnection[]>([])
  const [, setHasEditedConnections] = useState(false)
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null)
  const [pointTypes, setPointTypes] = useState<Record<string, string>>({})
  const [popover, setPopover] = useState<(PopoverContent & { x: number; y: number }) | null>(null)
  const [weatherPopover, setWeatherPopover] = useState<{
    point: PlanPoint
    data: WeatherData
    x: number
    y: number
  } | null>(null)
  const [cityCard, setCityCard] = useState<{ city: string; weather: WeatherData } | null>(null)
  const popoverRef = useRef(popover)
  popoverRef.current = popover
  const weatherPopoverRef = useRef(weatherPopover)
  weatherPopoverRef.current = weatherPopover
  const overlayClickedAt = useRef(0)
  const hotspotClickedAt = useRef(0)
  const [pendingHotspot, setPendingHotspot] = useState<{
    name: string
    poiId: string
    lng: number
    lat: number
    x: number
    y: number
    category: string | null
    address: string | null
    city: string | null
    guessedType: PointTypeKey | null
  } | null>(null)
  const { showToast } = useToast()

  const openPopover = useCallback((p: (PopoverContent & { x: number; y: number }) | null) => {
    if (!p && popoverRef.current) overlayClickedAt.current = Date.now()
    popoverRef.current = p
    setPopover(p)
  }, [])

  const applyLoadedPoints = useCallback((loadedPoints: PlanPoint[]) => {
    setPoints(loadedPoints)
    setPointTypes(
      Object.fromEntries(
        loadedPoints.filter(point => point.point_type).map(point => [point.id, point.point_type as string]),
      ),
    )
  }, [])

  const dismissGuide = useCallback(() => {
    localStorage.setItem('plan_edit_guide_seen', '1')
    setShowGuide(false)
  }, [])

  const closeWeatherPopover = useCallback(() => {
    if (weatherPopoverRef.current) overlayClickedAt.current = Date.now()
    weatherPopoverRef.current = null
    setWeatherPopover(null)
  }, [])

  const { map, AMap, ready, containerRef } = useAMap({
    center: [121.4737, 31.2304],
    zoom: 13,
  })

  const handlePinClick = useCallback(
    (pointId: string, cx: number, cy: number) => {
      overlayClickedAt.current = Date.now()
      if (connectingFrom) {
        if (pointId !== connectingFrom && id) {
          const exists = connections.some(
            c =>
              (c.fromId === connectingFrom && c.toId === pointId) ||
              (c.fromId === pointId && c.toId === connectingFrom),
          )
          if (!exists) {
            connectionsApi
              .create(id, {
                from_point_id: connectingFrom,
                to_point_id: pointId,
                mode: 'walking',
              })
              .then(({ data }) => {
                const c = data.data
                setConnections(prev => [
                  ...prev,
                  { id: c.id, fromId: c.from_point_id, toId: c.to_point_id, mode: c.mode },
                ])
                setHasEditedConnections(true)
              })
              .catch(() => {
                showToast('创建连线失败', 'error')
              })
          }
        }
        setConnectingFrom(null)
        return
      }
      const point = points.find(p => p.id === pointId)
      if (!point) return
      openPopover({
        type: 'point',
        point,
        pointIndex: points.indexOf(point),
        pointType: pointTypes[pointId] || null,
        x: cx,
        y: cy,
      })
    },
    [connectingFrom, connections, id, points, pointTypes, openPopover, showToast],
  )

  const handleConnClick = useCallback(
    (connId: string, cx: number, cy: number) => {
      overlayClickedAt.current = Date.now()
      const conn = connections.find(c => c.id === connId)
      if (!conn) return
      const from = points.find(p => p.id === conn.fromId)
      const to = points.find(p => p.id === conn.toId)
      if (!from || !to) return
      openPopover({
        type: 'connection',
        connId,
        connection: conn,
        fromPoint: from,
        fromIndex: points.indexOf(from),
        toPoint: to,
        toIndex: points.indexOf(to),
        x: cx,
        y: cy,
      })
    },
    [connections, points, openPopover],
  )

  useMapOverlays({
    map,
    AMap,
    ready,
    points,
    connections,
    connectingFrom,
    pointTypes,
    pendingAiPoints,
    previewPlanOption,
    onPointClick: handlePinClick,
    onConnectionClick: handleConnClick,
    onPendingAiPointAccept: clientId => {
      const point = pendingAiPoints.find(item => item.clientId === clientId)
      if (!point || !id) return
      if (points.some(savedPoint => isDuplicateSavedPoint(point, savedPoint))) {
        setPendingAiPoints(prev => prev.filter(item => item.clientId !== clientId))
        showToast('该地点已在行程中', 'error')
        return
      }
      const req: CreatePointRequest = {
        day_index: point.day_index || 1,
        name: point.name,
        address: optionalText(point.address),
        amap_poi_id: optionalText(point.amap_poi_id),
        city: optionalText(point.city ?? plan?.destination_city),
        longitude: point.longitude,
        latitude: point.latitude,
        stay_minutes: optionalNumber(point.stay_minutes),
        note: optionalText(point.note),
      }
      setSaving(true)
      pointsApi
        .create(id, req)
        .then(({ data }) => {
          setPoints(prev => [...prev, data.data])
          setPendingAiPoints(prev => prev.filter(item => item.clientId !== clientId))
          showToast('已加入行程', 'success')
          flashSaving()
        })
        .catch(err => {
          const message = err.response?.data?.error?.message || '添加 AI 推荐地点失败'
          showToast(message.includes('already exists') ? '该地点已在行程中' : message, 'error')
          setSaving(false)
        })
    },
    onPendingAiPointReject: clientId => {
      setPendingAiPoints(prev => prev.filter(item => item.clientId !== clientId))
    },
  })

  const handleWeatherBadgeClick = useCallback(
    (pointId: string, data: WeatherData, cx: number, cy: number) => {
      openPopover(null)
      const point = points.find(p => p.id === pointId)
      if (point) setWeatherPopover({ point, data, x: cx, y: cy })
    },
    [points, openPopover],
  )

  useWeatherOverlays({
    map,
    AMap,
    ready,
    points,
    fallbackCity: plan?.destination_city ?? '',
    onBadgeClick: handleWeatherBadgeClick,
    onCityCard: setCityCard,
    onError: message => showToast(message, 'error'),
  })

  useEffect(() => {
    if (!id) return
    plansApi
      .get(id)
      .then(({ data }) => setPlan(data.data))
      .catch(() => {
        showToast('规划加载失败', 'error')
        navigate('/plans')
      })
    pointsApi
      .list(id)
      .then(({ data }) => applyLoadedPoints(data.data))
      .catch(() => {
        showToast('标点加载失败', 'error')
      })
    connectionsApi
      .list(id)
      .then(({ data }) => {
        const loaded: MapConnection[] = data.data.map(c => ({
          id: c.id,
          fromId: c.from_point_id,
          toId: c.to_point_id,
          mode: c.mode,
        }))
        if (loaded.length > 0) {
          setConnections(loaded)
          setHasEditedConnections(true)
        }
      })
      .catch(() => {
        showToast('连线加载失败', 'error')
      })
  }, [id, applyLoadedPoints, navigate, showToast])

  useEffect(() => {
    const m = map.current
    if (!m || !AMap.current || !ready) return
    const handler = async (e: any) => {
      if (Date.now() - overlayClickedAt.current < 300) return
      if (Date.now() - hotspotClickedAt.current < 400) return
      setPendingHotspot(null)
      if (weatherPopoverRef.current) {
        closeWeatherPopover()
        return
      }
      if (popoverRef.current) {
        openPopover(null)
        return
      }
      if (connectingFrom) {
        setConnectingFrom(null)
        return
      }
      if (!id) return
      const lng = e.lnglat.getLng()
      const lat = e.lnglat.getLat()
      setPendingMapPoint({ longitude: lng, latitude: lat, city: plan?.destination_city })
    }
    m.on('click', handler)
    return () => {
      m.off('click', handler)
    }
  }, [AMap, map, ready, id, connectingFrom, openPopover, closeWeatherPopover, plan?.destination_city])

  // Hotspot POI click → rich anchored bubble
  useEffect(() => {
    const m = map.current
    const M = AMap.current
    if (!m || !M || !ready) return
    const handler = (e: any) => {
      hotspotClickedAt.current = Date.now()
      const lng = e.lnglat.getLng()
      const lat = e.lnglat.getLat()
      const name = e.name as string
      const poiId = e.id as string
      const pos = m.lngLatToContainer(new M.LngLat(lng, lat))
      setPendingHotspot({
        name,
        poiId,
        lng,
        lat,
        x: pos.x,
        y: pos.y,
        category: null,
        address: null,
        city: planRef.current?.destination_city ?? null,
        guessedType: null,
      })
      // Graceful enrichment — bubble works even if this fails
      mapApi
        .poiDetail(poiId)
        .then(({ data }) => {
          const d = data.data
          setPendingHotspot(prev =>
            prev && prev.poiId === poiId
              ? {
                  ...prev,
                  category: d.type_name,
                  address: d.address,
                  city: d.city || prev.city,
                  guessedType: amapTypeToPointType(d.type_name),
                }
              : prev,
          )
        })
        .catch(err => {
          console.warn('[hotspot] poiDetail failed', err)
        })
    }
    m.on('hotspotclick', handler)
    return () => {
      m.off('hotspotclick', handler)
    }
  }, [AMap, map, ready])

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const dismiss = () => {
      if (popoverRef.current) openPopover(null)
      setWeatherPopover(null)
      setPendingHotspot(null)
    }
    m.on('mapmove', dismiss)
    m.on('zoomchange', dismiss)
    return () => {
      m.off('mapmove', dismiss)
      m.off('zoomchange', dismiss)
    }
  }, [map, ready, openPopover])

  const handleSearchSelect = async (place: PlaceResult) => {
    if (!id) return
    const effDay = Math.min(Math.max(1, defaultDayIndex), plan?.day_count ?? 1)
    const req: CreatePointRequest = {
      day_index: effDay,
      name: place.name,
      address: place.address,
      amap_poi_id: place.poi_id,
      city: place.city || undefined,
      longitude: place.longitude,
      latitude: place.latitude,
    }
    try {
      setSaving(true)
      const { data } = await pointsApi.create(id, req)
      setPoints(prev => [...prev, data.data])
      setShowSearch(false)
      setDefaultDayIndex(effDay)
      flashSaving()
    } catch {
      showToast('添加地点失败', 'error')
      setSaving(false)
    }
  }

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
      setAdoptedPlanOptionId(adoptTarget.id)
      setPreviewPlanOption(null)
      setAdoptTarget(null)
      showToast(
        skipped > 0 ? `已写入 ${created.length} 个点位，跳过 ${skipped} 个重复` : `已写入 ${created.length} 个点位`,
        'success',
      )
      flashSaving()
    } catch {
      showToast('采用方案失败，请重试', 'error')
      setSaving(false)
    }
  }, [id, adoptTarget, plan?.destination_city, showToast])

  const handleCreateMapPoint = async () => {
    if (!id || !pendingMapPoint) return
    const name = newPointName.trim()
    if (!name) return
    const effDay = Math.min(Math.max(1, defaultDayIndex), plan?.day_count ?? 1)
    const req: CreatePointRequest = {
      day_index: effDay,
      name,
      longitude: pendingMapPoint.longitude,
      latitude: pendingMapPoint.latitude,
      city: pendingMapPoint.city,
    }
    try {
      setSaving(true)
      const { data } = await pointsApi.create(id, req)
      setPoints(prev => [...prev, data.data])
      setPendingMapPoint(null)
      setNewPointName('')
      setDefaultDayIndex(effDay)
      flashSaving()
    } catch {
      showToast('添加标点失败', 'error')
      setSaving(false)
    }
  }

  const handleAddHotspot = async (typeKey: string | null, dayIndex: number) => {
    if (!id || !pendingHotspot) return
    const hp = pendingHotspot
    const req: CreatePointRequest = {
      day_index: dayIndex,
      name: hp.name,
      longitude: hp.lng,
      latitude: hp.lat,
      amap_poi_id: hp.poiId,
      city: hp.city ?? undefined,
      address: hp.address ?? undefined,
      point_type: typeKey ?? undefined,
    }
    try {
      setSaving(true)
      const { data } = await pointsApi.create(id, req)
      setPoints(prev => [...prev, data.data])
      if (typeKey) {
        setPointTypes(prev => ({ ...prev, [data.data.id]: typeKey }))
      }
      setPendingHotspot(null)
      setDefaultDayIndex(dayIndex)
      flashSaving()
    } catch {
      showToast('添加失败', 'error')
      setSaving(false)
    }
  }

  const requestDeletePoint = (pointId: string) => {
    const point = points.find(p => p.id === pointId)
    if (point) setDeletePointTarget(point)
    openPopover(null)
  }

  const handleDeletePoint = async () => {
    if (!deletePointTarget) return
    const pointId = deletePointTarget.id
    if (!id) return
    try {
      setSaving(true)
      await pointsApi.delete(id, pointId)
      setPoints(prev => prev.filter(p => p.id !== pointId))
      setConnections(prev => prev.filter(c => c.fromId !== pointId && c.toId !== pointId))
      setPointTypes(prev => {
        const next = { ...prev }
        delete next[pointId]
        return next
      })
      setDeletePointTarget(null)
      flashSaving()
    } catch {
      showToast('删除标点失败', 'error')
      setSaving(false)
    }
  }

  const handleSetPointType = useCallback(
    (pointId: string, typeKey: string | null) => {
      if (!id) return
      setPointTypes(prev => {
        if (!typeKey) {
          const next = { ...prev }
          delete next[pointId]
          return next
        }
        return { ...prev, [pointId]: typeKey }
      })
      setPoints(prev => prev.map(point => (point.id === pointId ? { ...point, point_type: typeKey } : point)))
      setPopover(prev => {
        if (!prev || prev.type !== 'point' || prev.point.id !== pointId) return prev
        return { ...prev, pointType: typeKey }
      })
      pointsApi
        .update(id, pointId, { point_type: typeKey })
        .then(({ data }) => {
          setPoints(prev => prev.map(point => (point.id === pointId ? data.data : point)))
          flashSaving()
        })
        .catch(() => {
          showToast('保存标点类型失败', 'error')
        })
    },
    [id, showToast],
  )

  // ---- Drawer handlers ----

  const handleDrawerPatchPoint = useCallback(
    async (pointId: string, patch: UpdatePointRequest) => {
      if (!id) return
      const prevPoint = points.find(p => p.id === pointId)
      const prevType = pointTypes[pointId]
      // optimistic local update
      setPoints(prev => prev.map(p => (p.id === pointId ? { ...p, ...patch } : p)))
      if (patch.point_type !== undefined) {
        setPointTypes(prev => {
          if (!patch.point_type) {
            const next = { ...prev }
            delete next[pointId]
            return next
          }
          return { ...prev, [pointId]: patch.point_type }
        })
      }
      setSaving(true)
      try {
        const { data } = await pointsApi.update(id, pointId, patch)
        setPoints(prev => prev.map(p => (p.id === pointId ? data.data : p)))
        flashSaving()
      } catch {
        setPoints(prev => prev.map(p => (p.id === pointId ? (prevPoint ?? p) : p)))
        setPointTypes(prev => {
          const n = { ...prev }
          if (prevType === undefined) delete n[pointId]
          else n[pointId] = prevType
          return n
        })
        setSaving(false)
        showToast('保存失败', 'error')
      }
    },
    [id, points, pointTypes, showToast],
  )

  const handleDrawerReorder = useCallback(
    async (orderedIds: string[]) => {
      if (!id) return
      const prevPoints = points
      // reorder local points to match orderedIds
      const idMap = new Map(points.map(p => [p.id, p]))
      const newPoints = orderedIds.map(oid => idMap.get(oid)).filter(Boolean) as typeof points
      setPoints(newPoints)
      setSaving(true)
      try {
        await pointsApi.reorder(id, orderedIds)
        flashSaving()
      } catch {
        setPoints(prevPoints)
        setSaving(false)
        showToast('调整顺序失败', 'error')
      }
    },
    [id, points, showToast],
  )

  const handleDrawerMovePointToDay = useCallback(
    async (pointId: string, day: number) => {
      if (!id) return
      const prevPoints = points
      setPoints(prev => prev.map(p => (p.id === pointId ? { ...p, day_index: day } : p)))
      setSaving(true)
      try {
        const { data } = await pointsApi.update(id, pointId, { day_index: day })
        setPoints(prev => prev.map(p => (p.id === pointId ? data.data : p)))
        flashSaving()
      } catch {
        setPoints(prevPoints)
        setSaving(false)
        showToast('移动天失败', 'error')
      }
    },
    [id, points, showToast],
  )

  const handleDrawerAddPhotos = useCallback(
    async (pointId: string, files: File[]) => {
      if (!id) return
      setSaving(true)
      try {
        const { data } = await pointsApi.uploadPhotos(id, pointId, files)
        setPoints(prev => prev.map(p => (p.id === pointId ? { ...p, photos: data.data } : p)))
        flashSaving()
      } catch {
        setSaving(false)
        showToast('上传照片失败', 'error')
      }
    },
    [id, showToast],
  )

  const handleDrawerRemovePhoto = useCallback(
    async (pointId: string, index: number) => {
      if (!id) return
      const point = points.find(p => p.id === pointId)
      if (!point) return
      const next = point.photos.filter((_, i) => i !== index)
      const prevPoints = points
      setPoints(prev => prev.map(p => (p.id === pointId ? { ...p, photos: next } : p)))
      setSaving(true)
      try {
        await pointsApi.update(id, pointId, { photos: next })
        flashSaving()
      } catch {
        setPoints(prevPoints)
        setSaving(false)
        showToast('删除照片失败', 'error')
      }
    },
    [id, points, showToast],
  )

  const handleDrawerDeletePoint = (pointId: string) => {
    requestDeletePoint(pointId)
  }

  const handleDrawerAddDay = useCallback(async () => {
    if (!id) return
    const cur = planRef.current
    if (!cur) return
    setSaving(true)
    try {
      const { data } = await plansApi.update(id, { day_count: cur.day_count + 1, version: cur.version })
      planRef.current = data.data
      setPlan(data.data)
      setDefaultDayIndex(data.data.day_count)
      flashSaving()
    } catch {
      setSaving(false)
      showToast('添加天数失败', 'error')
    }
  }, [id, showToast])

  const confirmDeleteDay = useCallback(
    async (dayIndex: number) => {
      if (!id) return
      const cur = planRef.current
      if (!cur || cur.day_count <= 1) return
      setSaving(true)
      try {
        // reassign points: day_index === dayIndex -> max(1, dayIndex-1)
        // decrement day_index for all points with day_index > dayIndex
        const targetDay = dayIndex > 1 ? dayIndex - 1 : 1
        const updates: Promise<unknown>[] = []
        for (const pt of points) {
          if (pt.day_index === dayIndex) {
            updates.push(pointsApi.update(id, pt.id, { day_index: targetDay }))
          } else if (pt.day_index > dayIndex) {
            updates.push(pointsApi.update(id, pt.id, { day_index: pt.day_index - 1 }))
          }
        }
        await Promise.all(updates)
        const { data } = await plansApi.update(id, { day_count: cur.day_count - 1, version: cur.version })
        planRef.current = data.data
        setPlan(data.data)
        // update local points day_index
        setPoints(prev =>
          prev.map(p => {
            if (p.day_index === dayIndex) return { ...p, day_index: targetDay }
            if (p.day_index > dayIndex) return { ...p, day_index: p.day_index - 1 }
            return p
          }),
        )
        flashSaving()
      } catch {
        // Re-fetch to reconcile after partial failure
        try {
          const [{ data: pd }, { data: pl }] = await Promise.all([pointsApi.list(id), plansApi.get(id)])
          applyLoadedPoints(pd.data)
          planRef.current = pl.data
          setPlan(pl.data)
        } catch {
          /* swallow — already showing error */
        }
        setSaving(false)
        showToast('删除当天失败，已刷新', 'error')
      }
    },
    [id, points, showToast, applyLoadedPoints],
  )

  const requestDeleteDay = useCallback((dayIndex: number) => {
    if ((planRef.current?.day_count ?? 1) <= 1) return
    setDeleteDayTarget(dayIndex)
  }, [])

  const handleStartConnect = useCallback(
    (pointId: string) => {
      setConnectingFrom(pointId)
      openPopover(null)
    },
    [openPopover],
  )

  const handleSetConnectionMode = useCallback(
    (connId: string, mode: RouteMode) => {
      if (id)
        connectionsApi.update(id, connId, { mode }).catch(() => {
          showToast('保存连线方式失败', 'error')
        })
      setConnections(prev => prev.map(c => (c.id === connId ? { ...c, mode } : c)))
      setPopover(prev => {
        if (!prev || prev.type !== 'connection' || prev.connId !== connId) return prev
        return { ...prev, connection: { ...prev.connection, mode } }
      })
    },
    [id, showToast],
  )

  const requestDeleteConnection = useCallback(
    (connId: string) => {
      setDeleteConnectionTarget(connId)
      openPopover(null)
    },
    [openPopover],
  )

  const handleDeleteConnection = useCallback(() => {
    if (!id || !deleteConnectionTarget) return
    const connId = deleteConnectionTarget
    setHasEditedConnections(true)
    connectionsApi
      .delete(id, connId)
      .then(() => {
        setConnections(prev => prev.filter(c => c.id !== connId))
        setDeleteConnectionTarget(null)
        flashSaving()
      })
      .catch(() => {
        showToast('删除连线失败', 'error')
      })
  }, [deleteConnectionTarget, id, showToast])

  if (!plan) return <div style={{ padding: 40, textAlign: 'center' }}>加载中...</div>

  return (
    <div
      style={{ height: '100vh', display: 'flex', flexDirection: 'column', position: 'relative', background: '#f6f3ee' }}
    >
      {/* Top bar — slides up out of view while previewing a plan, so the preview pill owns the top edge */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 12,
          right: 12,
          zIndex: 20,
          paddingTop: 48,
          pointerEvents: 'none',
          transition: 'transform 0.28s ease, opacity 0.28s ease',
          transform: previewPlanOption ? 'translateY(-140%)' : 'none',
          opacity: previewPlanOption ? 0 : 1,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            pointerEvents: 'auto',
            background: 'rgba(255,255,255,0.88)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            borderRadius: 22,
            padding: '6px 6px 6px 8px',
            gap: 8,
            boxShadow: '0 2px 12px rgba(0,0,0,0.06)',
          }}
        >
          <button
            aria-label="返回规划列表"
            onClick={() => navigate('/plans')}
            style={{
              width: 44,
              height: 44,
              borderRadius: '50%',
              background: 'var(--paper)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              fontSize: 14,
              border: 'none',
              cursor: 'pointer',
              color: 'var(--ink)',
            }}
          >
            ←
          </button>
          <div style={{ flex: 1, minWidth: 0, padding: '0 4px' }}>
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: 'var(--ink)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {plan.title}
            </div>
            <div style={{ fontSize: 10, color: 'var(--pencil)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <span
                style={{
                  display: 'inline-block',
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: saving ? '#f4a825' : '#4caf50',
                  flexShrink: 0,
                }}
              />
              {saving ? '保存中…' : '已保存'} · {points.length} 标点 ·
              <span style={{ color: plan.visibility === 'public' ? 'var(--coral)' : 'var(--forest)', fontWeight: 600 }}>
                {plan.visibility === 'public' ? '公开' : '私密'}
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0, alignItems: 'center' }}>
            <button
              aria-label={plan.visibility === 'public' ? '切换为私密' : '切换为公开'}
              onClick={async () => {
                if (!id || !plan) return
                const next = plan.visibility === 'public' ? 'private' : 'public'
                try {
                  setSaving(true)
                  const { data } = await plansApi.update(id, { visibility: next, version: plan.version })
                  setPlan(data.data)
                } catch {
                  showToast('公开状态保存失败', 'error')
                } finally {
                  flashSaving()
                }
              }}
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                background: plan.visibility === 'public' ? 'rgba(232,111,90,0.1)' : 'rgba(136,136,136,0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: 'none',
                cursor: 'pointer',
              }}
            >
              {plan.visibility === 'public' ? (
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="var(--coral)" strokeWidth="1.6">
                  <circle cx="10" cy="10" r="8" />
                  <path d="M2 10h16M10 2c2.5 2.5 3.5 5 3.5 8s-1 5.5-3.5 8c-2.5-2.5-3.5-5-3.5-8s1-5.5 3.5-8z" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="#888" strokeWidth="1.6">
                  <rect x="4" y="9" width="12" height="9" rx="1" />
                  <path d="M7 9V6a3 3 0 016 0v3" />
                </svg>
              )}
            </button>
            <button
              aria-label="打开共享面板"
              onClick={() => setShowShare(true)}
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                background: 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: 'none',
                cursor: 'pointer',
              }}
            >
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="var(--pencil)" strokeWidth="1.6">
                <path d="M16 11c0 3-2.7 5.5-6 5.5a6.6 6.6 0 01-2.3-.4L4 17.5l1.2-3A5.1 5.1 0 014 11c0-3 2.7-5.5 6-5.5s6 2.5 6 5.5z" />
              </svg>
            </button>
            <button
              aria-label="添加地点"
              onClick={() => setShowSearch(true)}
              style={{
                minHeight: 44,
                padding: '0 14px',
                borderRadius: 16,
                background: 'var(--forest)',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                border: 'none',
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(26,92,76,0.25)',
              }}
            >
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth="2.5">
                <path d="M10 4v12M4 10h12" />
              </svg>
              <span style={{ color: '#fff', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>添加地点</span>
            </button>
          </div>
        </div>
      </div>

      {/* Map */}
      <div
        ref={containerRef}
        style={{
          // While previewing a plan, shrink the AI drawer so the map gets room to breathe.
          flex: showAI ? (previewPlanOption ? '0 0 66%' : '0 0 40%') : '1',
          minHeight: 200,
          transition: 'flex 0.3s ease',
          position: 'relative',
        }}
      >
        {/* Map popover */}
        {popover && (
          <MapPopover
            content={popover}
            x={popover.x}
            y={popover.y}
            onOpenDetail={point => {
              setDetailPoint(point)
              openPopover(null)
            }}
            onSetConnectionMode={handleSetConnectionMode}
            onDeleteConnection={requestDeleteConnection}
            onClose={() => openPopover(null)}
          />
        )}

        {detailPoint && (
          <PointDetailSheet
            point={detailPoint}
            pointType={pointTypes[detailPoint.id] ?? detailPoint.point_type ?? null}
            onSetPointType={handleSetPointType}
            onStartConnect={handleStartConnect}
            onDeletePoint={requestDeletePoint}
            onClose={() => setDetailPoint(null)}
          />
        )}

        {/* Weather popover */}
        {weatherPopover && (
          <WeatherPopover
            data={weatherPopover.data}
            pointName={weatherPopover.point.name}
            x={weatherPopover.x}
            y={weatherPopover.y}
            onClose={closeWeatherPopover}
          />
        )}

        {/* Hotspot POI add bubble */}
        {pendingHotspot && plan && (
          <POIAddBubble
            name={pendingHotspot.name}
            category={pendingHotspot.category}
            address={pendingHotspot.address}
            guessedType={pendingHotspot.guessedType}
            x={pendingHotspot.x}
            y={pendingHotspot.y}
            dayCount={plan.day_count ?? 1}
            defaultDay={Math.min(Math.max(1, defaultDayIndex), plan.day_count ?? 1)}
            onConfirm={handleAddHotspot}
            onClose={() => setPendingHotspot(null)}
          />
        )}

        {/* City weather card (zoom >= 12) */}
        {cityCard && (
          <CityWeatherCard
            city={cityCard.city}
            weather={cityCard.weather}
            onClick={() =>
              setWeatherPopover({
                point: { name: cityCard.city } as PlanPoint,
                data: cityCard.weather,
                x: 92,
                y: 248,
              })
            }
          />
        )}

        {/* Locate button */}
        {!showAI && !connectingFrom && <LocateButton map={map} AMap={AMap} ready={ready} />}

        {/* AI floating bubble */}
        {!showAI && !connectingFrom && (
          <button
            aria-label="打开 AI 旅行助手"
            onClick={() => setShowAI(true)}
            style={{
              position: 'absolute',
              bottom: 80,
              right: 14,
              zIndex: 8,
              width: 44,
              height: 44,
              borderRadius: '50%',
              background: 'var(--forest)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 6px 20px rgba(26,92,76,0.35)',
            }}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth="1.8">
              <path d="M4 4h12v10H8l-4 3V4z" />
              <path d="M7 8h6M7 11h4" />
            </svg>
          </button>
        )}

        {previewPlanOption && (
          <div
            style={{
              position: 'absolute',
              left: 12,
              right: 12,
              top: 12,
              zIndex: 9,
              background: 'rgba(255,255,255,0.94)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              border: '1px solid rgba(232,111,90,0.24)',
              borderRadius: 14,
              boxShadow: '0 10px 26px rgba(43,45,46,0.16)',
              padding: '9px 10px 9px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              animation: 'previewPillIn 0.28s ease',
            }}
          >
            <span className="preview-live-dot" aria-hidden="true" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  color: 'var(--coral)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {previewPlanOption.title}
              </div>
              <div
                style={{
                  fontSize: 10,
                  color: 'var(--pencil)',
                  marginTop: 2,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                临时点位 · 采用后写入行程
              </div>
            </div>
            <button
              type="button"
              aria-label="退出方案预览"
              onClick={() => setPreviewPlanOption(null)}
              style={{
                minHeight: 32,
                padding: '0 11px',
                borderRadius: 11,
                border: 'none',
                background: 'rgba(43,45,46,0.07)',
                color: 'var(--ink)',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              退出
            </button>
            <button
              type="button"
              aria-label="采用整套方案"
              disabled={previewLocked}
              onClick={() => {
                if (!previewLocked) handleAdoptPlanOption(previewPlanOption)
              }}
              style={{
                minHeight: 32,
                padding: '0 13px',
                borderRadius: 11,
                border: 'none',
                background: previewLocked ? 'rgba(43,45,46,0.10)' : 'var(--forest)',
                color: previewLocked ? 'var(--pencil)' : '#fff',
                fontSize: 11,
                fontWeight: 800,
                cursor: previewLocked ? 'default' : 'pointer',
                flexShrink: 0,
                boxShadow: previewLocked ? 'none' : '0 4px 12px rgba(26,92,76,0.28)',
              }}
            >
              {previewLocked ? '已锁定' : '采用整套'}
            </button>
          </div>
        )}

        {/* Connecting status bar */}
        {connectingFrom && (
          <div
            style={{
              position: 'absolute',
              bottom: 12,
              left: 10,
              right: 10,
              zIndex: 8,
              background: 'rgba(255,255,255,0.96)',
              backdropFilter: 'blur(10px)',
              borderRadius: 14,
              padding: '8px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              boxShadow: '0 4px 16px rgba(0,0,0,0.1)',
            }}
          >
            <div
              style={{
                width: 24,
                height: 24,
                borderRadius: '50%',
                background: '#E86F5A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <span style={{ fontSize: 12 }}>🔗</span>
            </div>
            <div style={{ flex: 1, fontSize: 11, color: '#2b2d2e' }}>点击另一个标点完成连线</div>
            <button
              aria-label="取消连线"
              onClick={() => setConnectingFrom(null)}
              style={{
                minHeight: 44,
                padding: '0 14px',
                borderRadius: 10,
                background: '#f0ebe3',
                fontSize: 11,
                color: '#888',
                fontWeight: 600,
                border: 'none',
                cursor: 'pointer',
              }}
            >
              取消
            </button>
          </div>
        )}

        {showGuide && !showAI && !connectingFrom && (
          <div
            style={{
              position: 'absolute',
              left: 12,
              right: 12,
              bottom: 142,
              zIndex: 8,
              background: 'rgba(255,255,255,0.96)',
              border: '1px solid var(--border)',
              borderRadius: 14,
              boxShadow: '0 8px 24px rgba(43,45,46,0.12)',
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)', marginBottom: 4 }}>开始编辑行程</div>
              <div style={{ fontSize: 11, color: 'var(--pencil)', lineHeight: 1.5 }}>
                点击地图添加标点，点标点可分类或连线，右下角可打开 AI 助手。
              </div>
            </div>
            <button
              aria-label="关闭编辑引导"
              onClick={dismissGuide}
              style={{
                minWidth: 58,
                minHeight: 44,
                borderRadius: 12,
                border: 'none',
                background: 'var(--forest)',
                color: '#fff',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              知道了
            </button>
          </div>
        )}
      </div>

      {!showAI && plan && (
        <PlanDrawer
          points={points}
          plan={plan}
          onPatchPoint={handleDrawerPatchPoint}
          onReorder={handleDrawerReorder}
          onMovePointToDay={handleDrawerMovePointToDay}
          onAddPhotos={handleDrawerAddPhotos}
          onRemovePhoto={handleDrawerRemovePhoto}
          onDeletePoint={handleDrawerDeletePoint}
          onAddDay={handleDrawerAddDay}
          onDeleteDay={requestDeleteDay}
        />
      )}

      {plan && (
        <div style={{ display: showAI ? 'contents' : 'none' }}>
          <AIChatPanel
            plan={plan}
            points={points}
            onClose={() => setShowAI(false)}
            onPendingPoints={handleAiPendingPoints}
            onPreviewPlanOption={handlePreviewPlanOption}
            onAdoptPlanOption={handleAdoptPlanOption}
            activePreviewPlanOptionId={previewPlanOption?.id ?? null}
            adoptedPlanOptionId={adoptedPlanOptionId}
            onRefreshPoints={() => {
              if (id)
                pointsApi
                  .list(id)
                  .then(({ data }) => applyLoadedPoints(data.data))
                  .catch(() => {
                    showToast('刷新标点失败', 'error')
                  })
            }}
          />
        </div>
      )}

      {showSearch && <SearchPanel onSelect={handleSearchSelect} onClose={() => setShowSearch(false)} />}
      {showShare && id && <SharePanel planId={id} onClose={() => setShowShare(false)} />}

      {pendingMapPoint && (
        <Modal
          title="添加标点"
          confirmText="添加"
          confirmDisabled={!newPointName.trim()}
          onConfirm={handleCreateMapPoint}
          onCancel={() => {
            setPendingMapPoint(null)
            setNewPointName('')
          }}
        >
          <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
            标点名称
            <input
              className="input-field"
              value={newPointName}
              onChange={e => setNewPointName(e.target.value)}
              placeholder="例如：外滩"
              autoFocus
            />
          </label>
        </Modal>
      )}

      {deletePointTarget && (
        <Modal
          title="删除标点"
          confirmText="删除"
          destructive
          onConfirm={handleDeletePoint}
          onCancel={() => setDeletePointTarget(null)}
        >
          <p style={{ color: 'var(--pencil)', fontSize: 14, lineHeight: 1.7 }}>
            将删除「{deletePointTarget.name}」以及相关连线。
          </p>
        </Modal>
      )}

      {deleteDayTarget !== null &&
        plan &&
        (() => {
          const dayPoints = groupByDay(points, plan.day_count)[deleteDayTarget - 1] ?? []
          const count = dayPoints.length
          return (
            <Modal
              title={`删除第 ${deleteDayTarget} 天？`}
              confirmText="删除"
              destructive
              onConfirm={() => {
                confirmDeleteDay(deleteDayTarget)
                setDeleteDayTarget(null)
              }}
              onCancel={() => setDeleteDayTarget(null)}
            >
              <p style={{ color: 'var(--pencil)', fontSize: 14, lineHeight: 1.7 }}>
                {count > 0
                  ? `该天的 ${count} 个标点将并入相邻天，操作不可撤销。`
                  : `确定删除第 ${deleteDayTarget} 天？`}
              </p>
            </Modal>
          )
        })()}

      {deleteConnectionTarget && (
        <Modal
          title="删除连线"
          confirmText="删除"
          destructive
          onConfirm={handleDeleteConnection}
          onCancel={() => setDeleteConnectionTarget(null)}
        >
          <p style={{ color: 'var(--pencil)', fontSize: 14, lineHeight: 1.7 }}>删除后可以重新选择两个标点建立连线。</p>
        </Modal>
      )}

      {adoptTarget && (
        <Modal
          title="采用整套方案"
          confirmText={`采用 · 写入 ${adoptTarget.points.length} 个点`}
          onConfirm={confirmAdoptPlan}
          onCancel={() => setAdoptTarget(null)}
        >
          <p style={{ color: 'var(--pencil)', fontSize: 14, lineHeight: 1.7 }}>
            将「{adoptTarget.title}」的 {adoptTarget.points.length} 个点位写入行程，已在行程中的重复地点会自动跳过。
          </p>
        </Modal>
      )}
    </div>
  )
}
