import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'

/** Reactive media query hook. Returns true when viewport matches the query. */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false
  )
  useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [query])
  return matches
}
import { useQueryClient } from '@tanstack/react-query'
import { aiApi } from '../api/ai'
import { pointsApi, type PlanPoint, type CreatePointRequest, type UpdatePointRequest } from '../api/points'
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
import { type RouteMode, type PointTypeKey, type MapConnection } from '../utils/constants'
import { amapTypeToPointType } from '../utils/poi-type'
import { optionalText, optionalNumber } from '../utils/optional-helpers'
import { formatPlanCities } from '../utils/plan-cities'
import { isDuplicateSavedPoint } from '../utils/point-dedup'
import SearchPanel from '../components/SearchPanel'
import SharePanel from '../components/SharePanel'
import AIChatPanel from '../components/AIChatPanel'
import MobileAISheet from '../components/MobileAISheet'
import PlanDrawer from '../components/PlanDrawer'
import LocateButton from '../components/LocateButton'
import { ConfirmModals } from '../components/plan-edit/ConfirmModals'
import PresenceCluster from '../components/PresenceCluster'
import { useToast } from '../components/toast-context'
import { useCollab } from '../hooks/use-collab'
import { useAuthStore } from '../stores/auth-store'
import { spawnGlowPulse } from '../utils/ripple'
import { plansQueryKey } from '../hooks/use-plans'
import './PlanEditPage.css'

export default function PlanEditPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const location = useLocation()
  const { user, token } = useAuthStore()
  const isMobile = useMediaQuery('(max-width: 767px)')
  const { showToast } = useToast()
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
  const [mobileWorkspaceMode, setMobileWorkspaceMode] = useState<'itinerary' | 'map'>(() =>
    (location.state as { openAI?: boolean } | null)?.openAI ? 'map' : 'map',
  )
  useEffect(() => {
    const st = location.state as { openAI?: boolean; initialPrompt?: string } | null
    if (st?.openAI) {
      // Desktop: the AI lives in the rail, so select its tab (and expand the rail
      // if it was collapsed). Mobile: open the AI bottom sheet.
      if (isMobile) setShowAI(true)
      else {
        setRailTab('ai')
        setRailCollapsed(false)
      }
    }
    if (st && (st.openAI || st.initialPrompt)) {
      navigate(location.pathname, { replace: true, state: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Collaborative editing state. `plan`/`points`/`connections` arrive from the
  // WebSocket `init` snapshot; every mutation is an optimistic op broadcast to peers.
  const {
    plan,
    points,
    connections: connectionsDto,
    usersOnline,
    connected,
    terminalCloseReason,
    addPoint,
    updatePoint,
    deletePoint,
    reorderPoints,
    addConnection,
    deleteConnection,
    updateConnectionMode,
    updatePlan,
    setFocus,
    reconnect,
    refresh,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useCollab(id ?? '', token ?? '')

  useEffect(() => {
    if (!terminalCloseReason) return
    void queryClient.invalidateQueries({ queryKey: plansQueryKey })
    showToast(terminalCloseReason === 'superseded' ? '该规划已在另一窗口打开' : '共享权限已失效', 'error')
    navigate('/plans', { replace: true })
  }, [terminalCloseReason, navigate, queryClient, showToast])

  // Undo / redo keyboard shortcuts. Ignored when focus is in a text field so
  // normal typing isn't hijacked.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return
      const t = e.target as HTMLElement | null
      const tag = t?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || t?.isContentEditable) return
      const key = e.key.toLowerCase()
      if (key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (key === 'y') {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  // Adapter (B2): the page + map overlays consume `MapConnection` ({ id, fromId,
  // toId, mode }); the collab hook returns the wire `PlanConnectionDto`.
  const connections = useMemo<MapConnection[]>(
    () =>
      connectionsDto.map(c => ({
        id: c.id,
        fromId: c.from_point_id,
        toId: c.to_point_id,
        mode: c.mode,
      })),
    [connectionsDto],
  )

  // Derived (B3): points carry `point_type` inline; the map/popover UI wants a lookup map.
  const pointTypes = useMemo<Record<string, string>>(() => {
    const m: Record<string, string> = {}
    for (const p of points) if (p.point_type) m[p.id] = p.point_type
    return m
  }, [points])

  const planRef = useRef<TripPlan | null>(plan)
  useEffect(() => {
    planRef.current = plan
  }, [plan])

  // Background AI title generation for plans created from the homepage agent.
  // Runs once, after the plan has loaded. Best-effort: on failure the placeholder
  // title simply stays. The title is applied as a plan.update op so peers see it too.
  const titleGenRef = useRef(false)
  useEffect(() => {
    if (titleGenRef.current || !titlePrompt || !id || !plan) return
    titleGenRef.current = true
    ;(async () => {
      try {
        const { data: titleRes } = await aiApi.generatePlanTitle(titlePrompt)
        const title = titleRes.data.title?.trim()
        if (!title) return
        updatePlan({ title })
      } catch {
        // best-effort — keep the placeholder title
      }
    })()
  }, [titlePrompt, id, plan, updatePlan])

  const [showSearch, setShowSearch] = useState(false)
  const [showShare, setShowShare] = useState(false)
  // showAI drives the MOBILE AI bottom sheet only. On desktop the AI lives in the
  // right rail, selected via railTab; the map is always visible beside it.
  const [showAI, setShowAI] = useState(false)
  const [railTab, setRailTab] = useState<'itinerary' | 'ai'>('itinerary')
  // Desktop only: the floating rail can be collapsed off-screen to free the map.
  const [railCollapsed, setRailCollapsed] = useState(false)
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

  // Presence: broadcast which point this client is focused on (the open popover /
  // detail sheet). Peers render a colored badge for it.
  const focusedPointId = popover?.type === 'point' ? popover.point.id : (detailPoint?.id ?? null)
  useEffect(() => {
    setFocus(focusedPointId)
  }, [focusedPointId, setFocus])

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
    // H2: refresh broadcasts a fresh init to every peer, not just this socket.
    reload: refresh,
    setSaving,
    flashSaving,
    showToast,
    openPopover,
    closeWeatherPopover,
  })

  const { map, AMap, ready, containerRef } = useAMap({
    center: [121.4737, 31.2304], // ultimate fallback; overridden on ready below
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
            addConnection(connectingFrom, pointId, 'walking')
            flashSaving()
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
    [connectingFrom, connections, id, points, pointTypes, openPopover, addConnection, markOverlayClicked],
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
    [connections, points, openPopover, markOverlayClicked],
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
        city: optionalText(point.city ?? plan?.cities?.[0]),
        longitude: point.longitude,
        latitude: point.latitude,
        stay_minutes: optionalNumber(point.stay_minutes),
        note: optionalText(point.note),
      }
      addPoint(req)
      setPendingAiPoints(prev => prev.filter(item => item.clientId !== clientId))
      showToast('已加入行程', 'success')
      flashSaving()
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
    fallbackCity: plan?.cities?.[0] ?? '',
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
        city: planRef.current?.cities?.[0] ?? null,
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
        city: planRef.current?.cities?.[0] ?? null,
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

  // One-time initial centering: fitView over existing points, else geolocate the user.
  // Wait until the collab `init` snapshot has landed (`plan` non-null) before choosing
  // a branch — otherwise an early `ready` with still-empty `points` would latch the
  // guard on geolocation and block the intended fitView for populated plans.
  const didInitCenter = useRef(false)
  useEffect(() => {
    const m = map.current
    if (!m || !ready || didInitCenter.current || !plan) return
    if (points.length > 0) {
      didInitCenter.current = true
      m.setFitView(null, false, [60, 60, 60, 60])
      return
    }
    // Empty plan: center on the user's location, fall back to the default center.
    if (navigator.geolocation) {
      let cancelled = false
      didInitCenter.current = true
      navigator.geolocation.getCurrentPosition(
        pos => {
          if (cancelled) return
          m.setCenter([pos.coords.longitude, pos.coords.latitude])
        },
        () => {}, // keep default center on denial/error
        { timeout: 5000 },
      )
      return () => {
        cancelled = true
      }
    }
  }, [map, ready, plan, points])

  const handleSearchSelect = (place: PlaceResult) => {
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
    addPoint(req)
    setShowSearch(false)
    setDefaultDayIndex(effDay)
    flashSaving()
  }

  const handleAddHotspot = (typeKey: string | null, dayIndex: number) => {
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
    addPoint(req)
    setPendingHotspot(null)
    setDefaultDayIndex(dayIndex)
    flashSaving()
  }

  const handleAddBlankPoint = (name: string, typeKey: string | null, dayIndex: number) => {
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
    addPoint(req)
    setPendingBlankClick(null)
    setDefaultDayIndex(dayIndex)
    flashSaving()
  }

  const requestDeletePoint = (pointId: string) => {
    const point = points.find(p => p.id === pointId)
    if (point) setDeletePointTarget(point)
    openPopover(null)
  }

  const handleDeletePoint = () => {
    if (!deletePointTarget || !id) return
    // Server CASCADE-removes attached connections and broadcasts each as its own
    // connection.delete ack, so we only need to delete the point here.
    deletePoint(deletePointTarget.id)
    setDeletePointTarget(null)
    flashSaving()
  }

  const handleSetPointType = useCallback(
    (pointId: string, typeKey: string | null) => {
      if (!id) return
      updatePoint(pointId, { point_type: typeKey })
      updatePopover(prev => {
        if (!prev || prev.type !== 'point' || prev.point.id !== pointId) return prev
        return { ...prev, pointType: typeKey }
      })
      flashSaving()
    },
    [id, updatePoint, updatePopover],
  )

  const handleSetPointDay = useCallback(
    (pointId: string, day: number) => {
      if (!id) return
      updatePoint(pointId, { day_index: day })
      updatePopover(prev => {
        if (!prev || prev.type !== 'point' || prev.point.id !== pointId) return prev
        return { ...prev, point: { ...prev.point, day_index: day } }
      })
      flashSaving()
    },
    [id, updatePoint, updatePopover],
  )

  // ---- Drawer handlers ----

  const handleDrawerPatchPoint = useCallback(
    (pointId: string, patch: UpdatePointRequest) => {
      if (!id) return
      updatePoint(pointId, patch)
      flashSaving()
    },
    [id, updatePoint],
  )

  const handleDrawerReorder = useCallback(
    (orderedIds: string[]) => {
      if (!id) return
      reorderPoints(orderedIds)
      flashSaving()
    },
    [id, reorderPoints],
  )

  const handleDrawerMovePointToDay = useCallback(
    (pointId: string, day: number) => {
      if (!id) return
      updatePoint(pointId, { day_index: day })
      flashSaving()
    },
    [id, updatePoint],
  )

  const handleDrawerAddPhotos = useCallback(
    async (pointId: string, files: File[]) => {
      if (!id) return
      // Photos upload is multipart REST (no op). After it lands, broadcast the new
      // photo list via an update op so peers see it too (decision B5).
      setSaving(true)
      try {
        const { data } = await pointsApi.uploadPhotos(id, pointId, files)
        updatePoint(pointId, { photos: data.data })
        flashSaving()
      } catch {
        setSaving(false)
        showToast('上传照片失败', 'error')
      }
    },
    [id, updatePoint, showToast],
  )

  const handleDrawerRemovePhoto = useCallback(
    (pointId: string, index: number) => {
      if (!id) return
      const point = points.find(p => p.id === pointId)
      if (!point) return
      const next = point.photos.filter((_, i) => i !== index)
      updatePoint(pointId, { photos: next })
      flashSaving()
    },
    [id, points, updatePoint],
  )

  const handleDrawerDeletePoint = (pointId: string) => {
    requestDeletePoint(pointId)
  }

  const handleDrawerAddDay = useCallback(() => {
    if (!id) return
    const cur = planRef.current
    if (!cur) return
    updatePlan({ day_count: cur.day_count + 1 })
    setDefaultDayIndex(cur.day_count + 1)
    flashSaving()
  }, [id, updatePlan])

  const confirmDeleteDay = useCallback(
    (dayIndex: number) => {
      if (!id) return
      const cur = planRef.current
      if (!cur || cur.day_count <= 1) return
      // Reassign points: those on the deleted day fall back to the previous day,
      // and everything after it shifts down one. Each is its own update op; peers
      // apply them as they arrive. Then shrink the plan's day_count.
      const targetDay = dayIndex > 1 ? dayIndex - 1 : 1
      for (const pt of points) {
        if (pt.day_index === dayIndex) {
          updatePoint(pt.id, { day_index: targetDay })
        } else if (pt.day_index > dayIndex) {
          updatePoint(pt.id, { day_index: pt.day_index - 1 })
        }
      }
      updatePlan({ day_count: cur.day_count - 1 })
      flashSaving()
    },
    [id, points, updatePoint, updatePlan],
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
      if (!id) return
      updateConnectionMode(connId, mode)
      updatePopover(prev => {
        if (!prev || prev.type !== 'connection' || prev.connId !== connId) return prev
        return { ...prev, connection: { ...prev.connection, mode } }
      })
      flashSaving()
    },
    [id, updateConnectionMode, updatePopover],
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
    deleteConnection(deleteConnectionTarget)
    setDeleteConnectionTarget(null)
    flashSaving()
  }, [deleteConnectionTarget, id, deleteConnection])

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

  // Peers currently connected to this room, excluding this client.
  const otherUsers = usersOnline.filter(u => u.user_id !== user?.id)
  const canManageShare = plan.owner_id === user?.id

  return (
    <div
      className={`plan-editor plan-editor--mode-${mobileWorkspaceMode}${showAI ? ' plan-editor--ai-open' : ''}`}
      style={{
        height: '100vh',
        display: 'flex',
        // Desktop: map (left) + right rail as a row. Mobile: single column with
        // the bottom-nav workspace modes and AI sheet.
        flexDirection: isMobile ? 'column' : 'row',
        position: 'relative',
        background: 'var(--bg)',
      }}
    >
      {/* Connection-lost banner — collab socket is down, reconnect in progress */}
      {!connected && (
        <div
          role="status"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            background: 'var(--error)',
            color: '#fff',
            padding: '8px',
            textAlign: 'center',
            fontSize: 13,
            fontWeight: 600,
            zIndex: 1000,
          }}
        >
          连接已断开，正在重连…
        </div>
      )}
      {/* Top bar — slides up out of view while previewing a plan, so the preview pill owns the top edge */}
      <div
        className="plan-editor__toolbar"
        style={{
          position: 'absolute',
          top: 0,
          left: 12,
          // Full-bleed over the map. The rail floats as an overlay below the
          // toolbar (not a column beside it), so the toolbar spans the top edge.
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
          className="plan-editor__toolbar-surface"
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
          <div className="plan-editor__identity" style={{ flex: 1, minWidth: 0, padding: '0 4px' }}>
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
            <div
              className="plan-editor__meta"
              style={{ fontSize: 10, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}
            >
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
              <span
                style={{ color: plan.visibility === 'public' ? 'var(--info)' : 'var(--primary)', fontWeight: 600 }}
              >
                {plan.visibility === 'public' ? '公开' : '私密'}
              </span>
            </div>
          </div>
          <div
            className="plan-editor__actions"
            style={{ display: 'flex', gap: 6, flexShrink: 0, alignItems: 'center' }}
          >
            <button
              className="plan-editor__utility plan-editor__utility--history"
              aria-label="撤回"
              disabled={!canUndo}
              onClick={() => undo()}
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                background: 'rgba(136,136,136,0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: 'none',
                cursor: canUndo ? 'pointer' : 'default',
                opacity: canUndo ? 1 : 0.35,
              }}
            >
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="var(--text-muted)" strokeWidth="1.7">
                <path d="M7 4L3 8l4 4" />
                <path d="M3 8h9a5 5 0 015 5v0a5 5 0 01-5 5H7" />
              </svg>
            </button>
            <button
              className="plan-editor__utility plan-editor__utility--history"
              aria-label="重做"
              disabled={!canRedo}
              onClick={() => redo()}
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                background: 'rgba(136,136,136,0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: 'none',
                cursor: canRedo ? 'pointer' : 'default',
                opacity: canRedo ? 1 : 0.35,
              }}
            >
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="var(--text-muted)" strokeWidth="1.7">
                <path d="M13 4l4 4-4 4" />
                <path d="M17 8H8a5 5 0 00-5 5v0a5 5 0 005 5h5" />
              </svg>
            </button>
            <button
              className="plan-editor__utility plan-editor__utility--visibility"
              aria-label={plan.visibility === 'public' ? '切换为私密' : '切换为公开'}
              onClick={() => {
                if (!id || !plan) return
                const next = plan.visibility === 'public' ? 'private' : 'public'
                updatePlan({ visibility: next })
                flashSaving()
              }}
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                background:
                  plan.visibility === 'public'
                    ? 'color-mix(in srgb, var(--info) 10%, transparent)'
                    : 'rgba(136,136,136,0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: 'none',
                cursor: 'pointer',
              }}
            >
              {plan.visibility === 'public' ? (
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="var(--info)" strokeWidth="1.6">
                  <circle cx="10" cy="10" r="8" />
                  <path d="M2 10h16M10 2c2.5 2.5 3.5 5 3.5 8s-1 5.5-3.5 8c-2.5-2.5-3.5-5-3.5-8s1-5.5 3.5-8z" />
                </svg>
              ) : (
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="var(--text-muted)"
                  strokeWidth="1.6"
                >
                  <rect x="4" y="9" width="12" height="9" rx="1" />
                  <path d="M7 9V6a3 3 0 016 0v3" />
                </svg>
              )}
            </button>
            {/* Owner invites & manages; a non-owner member (only members can stay
                on this collaborative page) gets a read-only "查看协作成员" entry. */}
            <button
              className="plan-share-trigger plan-editor__utility plan-editor__utility--share"
              aria-label={canManageShare ? '邀请搭子' : '查看协作成员'}
              onClick={() => setShowShare(true)}
              style={{
                minHeight: 44,
                padding: '0 12px',
                borderRadius: 16,
                background: 'color-mix(in srgb, var(--primary) 9%, transparent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                border: 'none',
                cursor: 'pointer',
                color: 'var(--primary)',
                flexShrink: 0,
              }}
            >
              {canManageShare ? (
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
                  <circle cx="7" cy="7" r="3" />
                  <path d="M2.5 16c.4-3 2-4.5 4.5-4.5s4.1 1.5 4.5 4.5M14 6v6M11 9h6" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
                  <circle cx="7" cy="7.5" r="2.5" />
                  <circle cx="14" cy="7.5" r="2.5" />
                  <path d="M2 16c.3-2.6 1.8-4 4.5-4s4.2 1.4 4.5 4M12.5 12.2c2.2.2 3.6 1.5 3.9 3.8" />
                </svg>
              )}
              <span
                className="plan-share-trigger__label"
                style={{ fontSize: 12, fontWeight: 650, whiteSpace: 'nowrap' }}
              >
                {canManageShare ? '邀请搭子' : '查看协作成员'}
              </span>
            </button>
            <button
              className="plan-editor__add-place"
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
        className="plan-editor__map"
        style={{
          // Desktop: map is full-bleed; the rail floats over it as an overlay.
          // Mobile: AI is a sheet overlay, map stays full height.
          flex: '1',
          minHeight: 200,
          transition: 'flex 0.3s ease',
          position: 'relative',
        }}
      >
        {/* Presence: compact map overlay with a detailed collaborator list on demand.
            Inviting lives on the toolbar "邀请搭子" button, so this only appears
            once another collaborator is online. */}
        {!previewPlanOption && otherUsers.length > 0 && (
          <PresenceCluster users={otherUsers} points={points} />
        )}

        {/* Map popover */}
        {popover && (
          <MapPopover
            content={popover}
            planId={id!}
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

        {/* Locate button. Mobile hides it while the AI sheet is open; desktop
            always shows it (moved bottom-left in CSS to clear the floating rail). */}
        {(isMobile ? !showAI : true) && !connectingFrom && <LocateButton map={map} AMap={AMap} ready={ready} />}

        {/* AI floating bubble — mobile-only shortcut that opens the AI sheet. On
            desktop the AI lives in the always-visible rail tab, so no bubble (it
            would also fall under the floating rail). */}
        {isMobile && !showAI && !connectingFrom && (
          <button
            aria-label="打开当前规划的 AI 搭档"
            className="agent-fab agent-fab--map"
            onClick={e => {
              spawnGlowPulse(e)
              setShowAI(true)
            }}
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="#fff"
            >
              <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z" />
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
              // Mobile: lift above the fixed bottom nav (--editor-nav-h) so the hint + 取消
              // aren't hidden behind it. Desktop has no bottom nav, so sit near the edge.
              bottom: isMobile ? 'calc(var(--editor-nav-h) + 24px + env(safe-area-inset-bottom))' : 12,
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

        {isMobile && showGuide && !showAI && !connectingFrom && (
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
                点击地图添加标点，点标点可分类或连线；移动端可从底栏切换到 AI。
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

      {/* Mobile itinerary: full-screen workspace toggled by the bottom nav. */}
      {plan && isMobile && (
        <div className="plan-editor__itinerary">
          <PlanDrawer
            points={points}
            plan={plan}
            usersOnline={otherUsers}
            setFocus={setFocus}
            onPatchPoint={handleDrawerPatchPoint}
            onReorder={handleDrawerReorder}
            onMovePointToDay={handleDrawerMovePointToDay}
            onAddPhotos={handleDrawerAddPhotos}
            onRemovePhoto={handleDrawerRemovePhoto}
            onDeletePoint={handleDrawerDeletePoint}
            onAddDay={handleDrawerAddDay}
            onDeleteDay={requestDeleteDay}
            forceExpanded={mobileWorkspaceMode === 'itinerary'}
          />
        </div>
      )}

      {/* Desktop left rail: a floating glass card over the map, hosting the
          itinerary and the AI assistant as two tabs. Both panes stay mounted
          (toggled with `hidden`) so conversation and drawer state survive tab
          switches. It can be collapsed off-screen to a reopen button. */}
      {plan && !isMobile && (
        <aside
          className={`plan-editor__rail${railCollapsed ? ' plan-editor__rail--collapsed' : ''}`}
          aria-label="行程与 AI 搭档"
          aria-hidden={railCollapsed}
        >
          <div className="plan-editor__rail-tabs" role="tablist" aria-label="切换行程与 AI 搭档">
            <button
              type="button"
              role="tab"
              aria-selected={railTab === 'itinerary'}
              className={railTab === 'itinerary' ? 'is-active' : ''}
              onClick={() => setRailTab('itinerary')}
            >
              行程
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={railTab === 'ai'}
              className={railTab === 'ai' ? 'is-active' : ''}
              onClick={() => setRailTab('ai')}
            >
              AI 搭档
            </button>
            <button
              type="button"
              className="plan-editor__rail-collapse"
              aria-label="收起侧边栏"
              onClick={() => setRailCollapsed(true)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </button>
          </div>

          <div className="plan-editor__rail-pane" hidden={railTab !== 'itinerary'}>
            <PlanDrawer
              points={points}
              plan={plan}
              usersOnline={otherUsers}
              setFocus={setFocus}
              onPatchPoint={handleDrawerPatchPoint}
              onReorder={handleDrawerReorder}
              onMovePointToDay={handleDrawerMovePointToDay}
              onAddPhotos={handleDrawerAddPhotos}
              onRemovePhoto={handleDrawerRemovePhoto}
              onDeletePoint={handleDrawerDeletePoint}
              onAddDay={handleDrawerAddDay}
              onDeleteDay={requestDeleteDay}
              variant="rail"
            />
          </div>

          <div className="plan-editor__rail-pane" hidden={railTab !== 'ai'}>
            <AIChatPanel
              plan={plan}
              points={points}
              initialPrompt={initialAiPrompt}
              onClose={() => setRailTab('itinerary')}
              onPendingPoints={handleAiPendingPoints}
              onPreviewPlanOption={handlePreviewPlanOption}
              onAdoptPlanOption={handleAdoptPlanOption}
              activePreviewPlanOptionId={previewPlanOption?.id ?? null}
              adoptedPlanOptionId={adoptedPlanOptionId}
              onRefreshPoints={reconnect}
            />
          </div>
        </aside>
      )}

      {/* Reopen button shown when the desktop rail is collapsed. */}
      {plan && !isMobile && railCollapsed && (
        <button
          type="button"
          className="plan-editor__rail-reopen"
          aria-label="展开侧边栏"
          onClick={() => setRailCollapsed(false)}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M9 6l6 6-6 6" />
          </svg>
          <span>行程</span>
        </button>
      )}

      {plan && isMobile && (
        <MobileAISheet isOpen={showAI} onClose={() => setShowAI(false)}>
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
            onRefreshPoints={reconnect}
          />
        </MobileAISheet>
      )}


      <nav className="plan-editor__mobile-nav" aria-label="编辑工作区">
        {(
          [
            ['itinerary', '行程', '≡'],
            ['map', '地图', '⌖'],
          ] as const
        ).map(([mode, label, icon]) => (
          <button
            key={mode}
            type="button"
            className={mobileWorkspaceMode === mode ? 'is-active' : ''}
            aria-pressed={mobileWorkspaceMode === mode}
            onClick={() => {
              setMobileWorkspaceMode(mode)
              if (mode !== 'map') setShowGuide(false)
            }}
          >
            <span aria-hidden="true">{icon}</span>
            {label}
          </button>
        ))}
      </nav>

      {showSearch && <SearchPanel onSelect={handleSearchSelect} onClose={() => setShowSearch(false)} />}
      {showShare && id && (
        <SharePanel
          planId={id}
          canManage={canManageShare}
          onClose={() => setShowShare(false)}
          trip={{ city: formatPlanCities(plan.cities), days: plan.day_count, visibility: plan.visibility }}
        />
      )}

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
