import { useEffect, useState, useCallback, useRef } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { plansApi } from '../api/plans'
import { aiApi } from '../api/ai'
import { pointsApi, type PlanPoint, type CreatePointRequest, type UpdatePointRequest } from '../api/points'
import { connectionsApi } from '../api/connections'
import { mapApi, type PlaceResult } from '../api/map'
import type { TripPlan } from '../types/api'
import { useAMap } from '../hooks/use-amap'
import { useMapOverlays } from '../hooks/use-map-overlays'
import { useWeatherOverlays } from '../hooks/use-weather-overlays'
import { useAiPlanWorkflow } from '../hooks/use-ai-plan-workflow'
import { usePopoverState } from '../hooks/use-popover-state'
import MapPopover from '../components/MapPopover'
import PointDetailSheet from '../components/PointDetailSheet'
import WeatherPopover from '../components/WeatherPopover'
import CityWeatherCard from '../components/CityWeatherCard'
import POIAddBubble from '../components/POIAddBubble'
import PointAddBubble from '../components/PointAddBubble'
import type { WeatherData } from '../api/weather'
import { type RouteMode, type PointTypeKey } from '../utils/constants'
import { amapTypeToPointType } from '../utils/poi-type'
import { optionalText, optionalNumber } from '../utils/optional-helpers'
import { isDuplicateSavedPoint } from '../utils/point-dedup'
import SearchPanel from '../components/SearchPanel'
// TODO: re-enable once polished
// import SharePanel from '../components/SharePanel'
import AIChatPanel from '../components/AIChatPanel'
import PlanDrawer from '../components/PlanDrawer'
import LocateButton from '../components/LocateButton'
import { ConfirmModals } from '../components/plan-edit/ConfirmModals'
import { useToast } from '../components/toast-context'
import { usePlanData } from '../hooks/use-plan-data'
import { spawnRipple } from '../utils/ripple'

export default function PlanEditPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  // One-shot handoff from the homepage agent entry: open the AI panel and remember
  // the first prompt to auto-send. Captured once; state is cleared so a refresh or
  // back-nav does not re-trigger it.
  const [initialAiPrompt] = useState<string | undefined>(
    () => (location.state as { initialPrompt?: string } | null)?.initialPrompt,
  )
  // One-shot: when the homepage agent created this plan with a placeholder title,
  // it passes generateTitle + the prompt so the editor can fetch an AI title in the
  // background and patch it in. Captured before the effect below clears the state.
  const [titlePrompt] = useState<string | undefined>(() => {
    const st = location.state as { generateTitle?: boolean; initialPrompt?: string } | null
    return st?.generateTitle ? st.initialPrompt : undefined
  })
  useEffect(() => {
    const st = location.state as { openAI?: boolean; initialPrompt?: string } | null
    if (st?.openAI) setShowAI(true)
    if (st && (st.openAI || st.initialPrompt)) {
      navigate(location.pathname, { replace: true, state: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const { plan, setPlan, points, setPoints, connections, setConnections, pointTypes, setPointTypes } = usePlanData(id)

  const planRef = useRef<TripPlan | null>(plan)
  useEffect(() => {
    planRef.current = plan
  }, [plan])

  // Background AI title generation for plans created from the homepage agent.
  // Runs once, after the plan has loaded. Best-effort: on failure (or a version
  // conflict) the placeholder title simply stays. Patching setPlan updates the
  // header live since the plan is held in local state, not a shared cache.
  const titleGenRef = useRef(false)
  useEffect(() => {
    if (titleGenRef.current || !titlePrompt || !id || !plan) return
    titleGenRef.current = true
    ;(async () => {
      try {
        const { data: titleRes } = await aiApi.generatePlanTitle(titlePrompt)
        const title = titleRes.data.title?.trim()
        const cur = planRef.current
        if (!title || !cur) return
        const { data } = await plansApi.update(id, { title, version: cur.version })
        setPlan(data.data)
      } catch {
        // best-effort — keep the placeholder title
      }
    })()
  }, [titlePrompt, id, plan, setPlan])

  const [showSearch, setShowSearch] = useState(false)
  // TODO: re-enable once polished
  // const [showShare, setShowShare] = useState(false)
  const [showAI, setShowAI] = useState(false)
  const [showGuide, setShowGuide] = useState(() => localStorage.getItem('plan_edit_guide_seen') !== '1')
  const [detailPoint, setDetailPoint] = useState<PlanPoint | null>(null)
  const [deletePointTarget, setDeletePointTarget] = useState<PlanPoint | null>(null)
  const [deleteDayTarget, setDeleteDayTarget] = useState<number | null>(null)
  const [deleteConnectionTarget, setDeleteConnectionTarget] = useState<string | null>(null)
  const [defaultDayIndex, setDefaultDayIndex] = useState(1)
  const [saving, setSaving] = useState(false)
  const flashSaving = () => {
    setSaving(true)
    setTimeout(() => setSaving(false), 500)
  }
  const [, setHasEditedConnections] = useState(false)
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null)
  const [cityCard, setCityCard] = useState<{ city: string; weather: WeatherData } | null>(null)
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
  const [pendingBlankClick, setPendingBlankClick] = useState<{
    x: number
    y: number
    lng: number
    lat: number
    city: string | null
  } | null>(null)
  const pendingBlankClickRef = useRef(pendingBlankClick)
  pendingBlankClickRef.current = pendingBlankClick
  const { showToast } = useToast()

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

  const {
    popover,
    weatherPopover,
    setWeatherPopover,
    openPopover,
    updatePopover,
    closeWeatherPopover,
    markOverlayClicked,
    isOverlayRecentlyClicked,
  } = usePopoverState()

  // Live refs for the map 'click' handler, whose effect deps intentionally exclude these
  // states — without refs it would read stale (initial) values and mis-handle dismissal.
  const popoverRef = useRef(popover)
  popoverRef.current = popover
  const weatherPopoverRef = useRef(weatherPopover)
  weatherPopoverRef.current = weatherPopover
  const pendingHotspotRef = useRef(pendingHotspot)
  pendingHotspotRef.current = pendingHotspot

  const {
    pendingAiPoints,
    setPendingAiPoints,
    previewPlanOption,
    setPreviewPlanOption,
    previewLocked,
    adoptTarget,
    setAdoptTarget,
    adoptedPlanOptionId,
    handleAiPendingPoints,
    handlePreviewPlanOption,
    handleAdoptPlanOption,
    confirmAdoptPlan,
  } = useAiPlanWorkflow({
    id,
    plan,
    setPoints,
    setConnections,
    setSaving,
    flashSaving,
    showToast,
    openPopover,
    closeWeatherPopover,
  })

  const { map, AMap, ready, containerRef } = useAMap({
    center: [121.4737, 31.2304],
    zoom: 13,
  })

  const handlePinClick = useCallback(
    (pointId: string, cx: number, cy: number) => {
      markOverlayClicked()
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
      markOverlayClicked()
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
    const m = map.current
    const M = AMap.current
    if (!m || !M || !ready) return
    const handler = async (e: any) => {
      // Connecting mode: map click always cancels — must be checked before
      // isOverlayRecentlyClicked, since openPopover(null) in handleStartConnect
      // sets the overlay timestamp, which would otherwise block the first cancel click.
      if (connectingFrom) {
        setConnectingFrom(null)
        return
      }
      if (isOverlayRecentlyClicked(300)) return
      if (Date.now() - hotspotClickedAt.current < 400) return
      // An open bubble/popover: the first map tap just dismisses it — it does not add a point.
      if (pendingHotspotRef.current) {
        setPendingHotspot(null)
        return
      }
      if (pendingBlankClickRef.current) {
        setPendingBlankClick(null)
        return
      }
      if (weatherPopoverRef.current) {
        closeWeatherPopover()
        return
      }
      if (popoverRef.current) {
        openPopover(null)
        return
      }
      if (!id) return
      const lng = e.lnglat.getLng()
      const lat = e.lnglat.getLat()
      const pos = m.lngLatToContainer(new M.LngLat(lng, lat))
      setPendingBlankClick({
        x: pos.x,
        y: pos.y,
        lng,
        lat,
        city: planRef.current?.destination_city ?? null,
      })
    }
    m.on('click', handler)
    return () => {
      m.off('click', handler)
    }
  }, [AMap, map, ready, id, connectingFrom, openPopover, closeWeatherPopover])

  // Hotspot POI click → rich anchored bubble
  useEffect(() => {
    const m = map.current
    const M = AMap.current
    if (!m || !M || !ready) return
    const handler = (e: any) => {
      // A just-closed bubble/popover (which calls markOverlayClicked on outside-dismiss) suppresses
      // this tap, so closing a bubble by tapping another POI won't immediately open a new one.
      if (isOverlayRecentlyClicked(300)) return
      hotspotClickedAt.current = Date.now()
      // Fallback guard: if a bubble/popover is still open, this tap only dismisses it.
      if (pendingHotspotRef.current) {
        setPendingHotspot(null)
        return
      }
      if (pendingBlankClickRef.current) {
        setPendingBlankClick(null)
        return
      }
      if (weatherPopoverRef.current) {
        closeWeatherPopover()
        return
      }
      if (popoverRef.current) {
        openPopover(null)
        return
      }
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
  }, [AMap, map, ready, openPopover, closeWeatherPopover, isOverlayRecentlyClicked])

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const dismiss = () => {
      if (popover) openPopover(null)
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

  const handleAddBlankPoint = async (name: string, typeKey: string | null, dayIndex: number) => {
    if (!id || !pendingBlankClick) return
    const bp = pendingBlankClick
    const req: CreatePointRequest = {
      day_index: dayIndex,
      name,
      longitude: bp.lng,
      latitude: bp.lat,
      city: bp.city ?? undefined,
      point_type: typeKey ?? undefined,
    }
    try {
      setSaving(true)
      const { data } = await pointsApi.create(id, req)
      setPoints(prev => [...prev, data.data])
      if (typeKey) {
        setPointTypes(prev => ({ ...prev, [data.data.id]: typeKey }))
      }
      setPendingBlankClick(null)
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
      updatePopover(prev => {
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

  const handleSetPointDay = useCallback(
    (pointId: string, day: number) => {
      if (!id) return
      setPoints(prev => prev.map(p => (p.id === pointId ? { ...p, day_index: day } : p)))
      updatePopover(prev => {
        if (!prev || prev.type !== 'point' || prev.point.id !== pointId) return prev
        return { ...prev, point: { ...prev.point, day_index: day } }
      })
      pointsApi
        .update(id, pointId, { day_index: day })
        .then(({ data }) => {
          setPoints(prev => prev.map(p => (p.id === pointId ? data.data : p)))
          flashSaving()
        })
        .catch(() => {
          showToast('移动天失败', 'error')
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
      updatePopover(prev => {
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

  if (!plan)
    return (
      <div
        style={{
          height: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 14,
          background: 'var(--bg)',
          color: 'var(--text-muted)',
        }}
      >
        <span className="locate-dot" aria-hidden="true" />
        <span style={{ fontSize: 13 }}>正在打开行程…</span>
      </div>
    )

  return (
    <div
      style={{ height: '100vh', display: 'flex', flexDirection: 'column', position: 'relative', background: 'var(--bg)' }}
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
            background: 'var(--glass-bg)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            borderRadius: 22,
            padding: '6px 6px 6px 8px',
            gap: 8,
            boxShadow: '0 2px 12px var(--shadow)',
          }}
        >
          <button
            aria-label="返回规划列表"
            onClick={() => navigate('/plans')}
            style={{
              width: 44,
              height: 44,
              borderRadius: '50%',
              background: 'var(--bg)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              fontSize: 14,
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text)',
            }}
          >
            ←
          </button>
          <div style={{ flex: 1, minWidth: 0, padding: '0 4px' }}>
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: 'var(--text)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {plan.title}
            </div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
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
              <span style={{ color: plan.visibility === 'public' ? 'var(--accent)' : 'var(--primary)', fontWeight: 600 }}>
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
                background: plan.visibility === 'public' ? 'color-mix(in srgb, var(--accent) 10%, transparent)' : 'rgba(136,136,136,0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: 'none',
                cursor: 'pointer',
              }}
            >
              {plan.visibility === 'public' ? (
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="var(--accent)" strokeWidth="1.6">
                  <circle cx="10" cy="10" r="8" />
                  <path d="M2 10h16M10 2c2.5 2.5 3.5 5 3.5 8s-1 5.5-3.5 8c-2.5-2.5-3.5-5-3.5-8s1-5.5 3.5-8z" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="var(--text-muted)" strokeWidth="1.6">
                  <rect x="4" y="9" width="12" height="9" rx="1" />
                  <path d="M7 9V6a3 3 0 016 0v3" />
                </svg>
              )}
            </button>
            {/* TODO: re-enable once polished */}
            {/* <button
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
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="var(--text-muted)" strokeWidth="1.6">
                <path d="M16 11c0 3-2.7 5.5-6 5.5a6.6 6.6 0 01-2.3-.4L4 17.5l1.2-3A5.1 5.1 0 014 11c0-3 2.7-5.5 6-5.5s6 2.5 6 5.5z" />
              </svg>
            </button> */}
            <button
              aria-label="添加地点"
              onClick={() => setShowSearch(true)}
              style={{
                minHeight: 44,
                padding: '0 14px',
                borderRadius: 16,
                background: 'var(--primary)',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                border: 'none',
                cursor: 'pointer',
                boxShadow: '0 2px 8px color-mix(in srgb, var(--primary) 25%, transparent)',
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
            dayCount={plan.day_count ?? 1}
            onOpenDetail={point => {
              setDetailPoint(point)
              openPopover(null)
            }}
            onSetPointType={handleSetPointType}
            onSetDayIndex={handleSetPointDay}
            onStartConnect={handleStartConnect}
            onDeletePoint={requestDeletePoint}
            onSetConnectionMode={handleSetConnectionMode}
            onDeleteConnection={requestDeleteConnection}
            onClose={() => openPopover(null)}
          />
        )}

        {detailPoint && <PointDetailSheet point={detailPoint} onClose={() => setDetailPoint(null)} />}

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
            // markOverlayClicked so the outside-click that closes this bubble doesn't also
            // fire the map handler and immediately open a new bubble at the tapped spot.
            onClose={() => {
              markOverlayClicked()
              setPendingHotspot(null)
            }}
          />
        )}

        {pendingBlankClick && plan && (
          <PointAddBubble
            x={pendingBlankClick.x}
            y={pendingBlankClick.y}
            lng={pendingBlankClick.lng}
            lat={pendingBlankClick.lat}
            city={pendingBlankClick.city}
            dayCount={plan.day_count ?? 1}
            defaultDay={Math.min(Math.max(1, defaultDayIndex), plan.day_count ?? 1)}
            onConfirm={handleAddBlankPoint}
            onClose={() => {
              markOverlayClicked()
              setPendingBlankClick(null)
            }}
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
            className="fab"
            onClick={e => {
              spawnRipple(e)
              setShowAI(true)
            }}
            style={{
              position: 'absolute',
              bottom: 80,
              right: 14,
              zIndex: 8,
              width: 44,
              height: 44,
              borderRadius: '50%',
              background: 'var(--primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 6px 20px color-mix(in srgb, var(--primary) 35%, transparent)',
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
              background: 'var(--glass-bg)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              border: '1px solid var(--accent-20)',
              borderRadius: 14,
              boxShadow: '0 10px 26px var(--shadow)',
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
                  color: 'var(--accent)',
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
                  color: 'var(--text-muted)',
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
                background: 'var(--text-10)',
                color: 'var(--text)',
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
                background: previewLocked ? 'var(--text-10)' : 'var(--primary)',
                color: previewLocked ? 'var(--text-muted)' : '#fff',
                fontSize: 11,
                fontWeight: 800,
                cursor: previewLocked ? 'default' : 'pointer',
                flexShrink: 0,
                boxShadow: previewLocked ? 'none' : '0 4px 12px color-mix(in srgb, var(--primary) 28%, transparent)',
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
              background: 'var(--glass-bg)',
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
              borderRadius: 14,
              padding: '8px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              boxShadow: '0 4px 16px var(--shadow)',
            }}
          >
            <div
              style={{
                width: 24,
                height: 24,
                borderRadius: '50%',
                background: 'var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <span style={{ fontSize: 12 }}>🔗</span>
            </div>
            <div style={{ flex: 1, fontSize: 11, color: 'var(--text)' }}>点击另一个标点完成连线</div>
            <button
              aria-label="取消连线"
              onClick={() => setConnectingFrom(null)}
              style={{
                minHeight: 44,
                padding: '0 14px',
                borderRadius: 10,
                background: 'var(--text-10)',
                fontSize: 11,
                color: 'var(--text-muted)',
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
              background: 'var(--glass-bg)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              border: '1px solid var(--border)',
              borderRadius: 14,
              boxShadow: '0 8px 24px var(--shadow)',
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>开始编辑行程</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5 }}>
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
                background: 'var(--primary)',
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
            initialPrompt={initialAiPrompt}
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
      {/* TODO: re-enable once polished */}
      {/* {showShare && id && <SharePanel planId={id} onClose={() => setShowShare(false)} />} */}

      <ConfirmModals
        plan={plan}
        points={points}
        deletePointTarget={deletePointTarget}
        deleteDayTarget={deleteDayTarget}
        deleteConnectionTarget={deleteConnectionTarget}
        adoptTarget={adoptTarget}
        onDeletePoint={handleDeletePoint}
        onDeleteDay={confirmDeleteDay}
        onDeleteConnection={handleDeleteConnection}
        onAdoptPlan={confirmAdoptPlan}
        onCancelDeletePoint={() => setDeletePointTarget(null)}
        onCancelDeleteDay={() => setDeleteDayTarget(null)}
        onCancelDeleteConnection={() => setDeleteConnectionTarget(null)}
        onCancelAdoptPlan={() => setAdoptTarget(null)}
      />
    </div>
  )
}
