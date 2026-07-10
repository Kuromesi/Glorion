import { useCallback, useRef, useState } from 'react'
import { useCollabWebSocket } from './use-collab-websocket'
import { useToast } from '../components/toast-context'
import type { TripPlan } from '../types/api'
import type { PlanPoint } from '../api/points'
import type { PlanConnectionDto } from '../api/connections'

/** The all-zero UUID. Sent as `resource_id` for ops the server keys off the
 *  payload instead (adds and reorders); the wire type requires a valid UUID. */
const NIL_UUID = '00000000-0000-0000-0000-000000000000'

/** A user currently connected to the plan's editing room. Mirrors the backend
 *  `OnlineUser` (`collab/message.rs`). */
export interface OnlineUser {
  user_id: string
  display_name: string
  color: string
  focus: string | null
}

export interface UseCollabReturn {
  plan: TripPlan | null
  points: PlanPoint[]
  connections: PlanConnectionDto[]
  usersOnline: OnlineUser[]
  connected: boolean
  addPoint: (point: Partial<PlanPoint>) => void
  updatePoint: (pointId: string, updates: Partial<PlanPoint>) => void
  deletePoint: (pointId: string) => void
  reorderPoints: (orderedIds: string[]) => void
  addConnection: (fromId: string, toId: string, mode?: string) => void
  deleteConnection: (connectionId: string) => void
  updateConnectionMode: (connectionId: string, mode: string) => void
  updatePlan: (updates: Partial<TripPlan>) => void
  setFocus: (pointId: string | null) => void
  /** Drop and reopen the socket, forcing a fresh `init` snapshot from the server.
   *  Used to reconcile after an out-of-band REST write the op stream didn't emit. */
  reconnect: () => void
}

/**
 * Collaborative-editing state for one plan's room.
 *
 * Optimistic model: local state changes immediately, then an op is sent over the
 * socket. The server broadcasts every op_ack to *all* clients (including the
 * originator), so message handling has to serve two roles at once — reconcile
 * the originator's optimistic entity, and apply the same change on remote peers
 * that never had it.
 *
 * Add ops are the subtle case. `point.add` / `connection.add` acks carry the
 * server-generated id in `resource_id`, not the client's temp id, so the
 * originator correlates its optimistic entity back via the echoed `client_op_id`
 * (tracked in `pendingAdds`). A remote peer sees an unknown `client_op_id` and
 * inserts the entity instead. Update / delete / plan.update acks carry the real
 * `resource_id`, so they apply uniformly by id on every client.
 */
/** Shown when a mutation is attempted while the collab socket is down. The edit
 *  is a no-op (not queued): an optimistic update would be silently clobbered by
 *  the next `init` snapshot on reconnect, making the user believe it was saved. */
const DISCONNECTED_MESSAGE = '连接已断开，修改未保存'

export function useCollab(planId: string, token: string): UseCollabReturn {
  const { showToast } = useToast()
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [points, setPoints] = useState<PlanPoint[]>([])
  const [connections, setConnections] = useState<PlanConnectionDto[]>([])
  const [usersOnline, setUsersOnline] = useState<OnlineUser[]>([])

  // client_op_id -> optimistic temp id, for correlating add acks/rejects.
  const pendingAdds = useRef<Map<string, string>>(new Map())

  const handleOpAck = useCallback((data: any) => {
    const { op_type, resource_id, result, resource_version, client_op_id } = data

    switch (op_type) {
      case 'point.add': {
        const tempId = pendingAdds.current.get(client_op_id)
        if (tempId) {
          pendingAdds.current.delete(client_op_id)
          setPoints(prev =>
            prev.map(p => (p.id === tempId ? { ...result, resource_version } : p)),
          )
        } else {
          // Another user's add — insert unless we somehow already have it.
          setPoints(prev =>
            prev.some(p => p.id === result.id) ? prev : [...prev, { ...result, resource_version }],
          )
        }
        break
      }
      case 'point.update':
      case 'point.move_day':
        setPoints(prev =>
          prev.map(p => (p.id === resource_id ? { ...p, ...result, resource_version } : p)),
        )
        break
      case 'point.delete':
        // CASCADE-removed connections arrive as their own connection.delete acks.
        setPoints(prev => prev.filter(p => p.id !== resource_id))
        break
      case 'point.reorder':
        // The ack only confirms success (no ordering payload). The originator
        // already applied its optimistic order; nothing more to reconcile here.
        break
      case 'connection.add': {
        const tempId = pendingAdds.current.get(client_op_id)
        if (tempId) {
          pendingAdds.current.delete(client_op_id)
          setConnections(prev =>
            prev.map(c => (c.id === tempId ? { ...result, resource_version } : c)),
          )
        } else {
          setConnections(prev =>
            prev.some(c => c.id === result.id) ? prev : [...prev, { ...result, resource_version }],
          )
        }
        break
      }
      case 'connection.update_mode':
        setConnections(prev =>
          prev.map(c => (c.id === resource_id ? { ...c, ...result, resource_version } : c)),
        )
        break
      case 'connection.delete':
        setConnections(prev => prev.filter(c => c.id !== resource_id))
        break
      case 'plan.update':
        setPlan(prev => (prev ? { ...prev, ...result, resource_version } : prev))
        break
    }
  }, [])

  const handleOpReject = useCallback((data: any) => {
    const { op_type, resource_id, current, client_op_id } = data

    switch (op_type) {
      case 'point.add': {
        // Roll back the optimistic point that was never persisted.
        const tempId = pendingAdds.current.get(client_op_id)
        if (tempId) {
          pendingAdds.current.delete(client_op_id)
          setPoints(prev => prev.filter(p => p.id !== tempId))
        }
        break
      }
      case 'connection.add': {
        const tempId = pendingAdds.current.get(client_op_id)
        if (tempId) {
          pendingAdds.current.delete(client_op_id)
          setConnections(prev => prev.filter(c => c.id !== tempId))
        }
        break
      }
      case 'point.update':
      case 'point.move_day':
        setPoints(prev => prev.map(p => (p.id === resource_id ? { ...p, ...current } : p)))
        break
      case 'connection.update_mode':
        setConnections(prev => prev.map(c => (c.id === resource_id ? { ...c, ...current } : c)))
        break
      case 'plan.update':
        setPlan(prev => (prev ? { ...prev, ...current } : prev))
        break
    }
  }, [])

  const onMessage = useCallback(
    (data: any) => {
      switch (data.type) {
        case 'init':
          setPlan(data.plan)
          setPoints(data.points)
          setConnections(data.connections)
          setUsersOnline(data.users_online)
          break
        case 'op_ack':
          handleOpAck(data)
          break
        case 'op_reject':
          handleOpReject(data)
          break
        case 'presence':
          setUsersOnline(prev =>
            prev.map(u => (u.user_id === data.user_id ? { ...u, focus: data.focus } : u)),
          )
          break
        case 'user_joined':
        case 'user_left':
          setUsersOnline(data.users_online)
          break
      }
    },
    [handleOpAck, handleOpReject],
  )

  const { connected, send, reconnect } = useCollabWebSocket(planId, token, { onMessage })

  const addPoint = useCallback(
    (point: Partial<PlanPoint>) => {
      if (!connected) {
        showToast(DISCONNECTED_MESSAGE, 'error')
        return
      }
      const clientOpId = crypto.randomUUID()
      const tempId = `temp-${clientOpId}`
      pendingAdds.current.set(clientOpId, tempId)

      const optimistic = { ...point, id: tempId, resource_version: 0 } as PlanPoint
      setPoints(prev => [...prev, optimistic])

      send({
        type: 'op',
        op_type: 'point.add',
        resource_id: NIL_UUID,
        resource_version: 0,
        client_op_id: clientOpId,
        payload: point,
      })
    },
    [send, connected, showToast],
  )

  const updatePoint = useCallback(
    (pointId: string, updates: Partial<PlanPoint>) => {
      if (!connected) {
        showToast(DISCONNECTED_MESSAGE, 'error')
        return
      }
      // Read the version from current state, not from inside the setState updater:
      // React defers the updater when another update is already queued on this
      // hook in the same tick, so a smuggled-out value would be a stale 0.
      const version = points.find(p => p.id === pointId)?.resource_version ?? 0
      setPoints(prev => prev.map(p => (p.id === pointId ? { ...p, ...updates } : p)))

      send({
        type: 'op',
        op_type: 'point.update',
        resource_id: pointId,
        resource_version: version,
        client_op_id: crypto.randomUUID(),
        payload: updates,
      })
    },
    [send, points, connected, showToast],
  )

  const deletePoint = useCallback(
    (pointId: string) => {
      if (!connected) {
        showToast(DISCONNECTED_MESSAGE, 'error')
        return
      }
      const version = points.find(p => p.id === pointId)?.resource_version ?? 0
      setPoints(prev => prev.filter(p => p.id !== pointId))

      send({
        type: 'op',
        op_type: 'point.delete',
        resource_id: pointId,
        resource_version: version,
        client_op_id: crypto.randomUUID(),
        payload: {},
      })
    },
    [send, points, connected, showToast],
  )

  const reorderPoints = useCallback(
    (orderedIds: string[]) => {
      if (!connected) {
        showToast(DISCONNECTED_MESSAGE, 'error')
        return
      }
      const orderMap = new Map(orderedIds.map((id, index) => [id, index]))
      const versions: Record<string, number> = {}
      for (const p of points) versions[p.id] = p.resource_version

      setPoints(prev =>
        prev.map(p => {
          const order = orderMap.get(p.id)
          return order === undefined ? p : { ...p, sort_order: order }
        }),
      )

      send({
        type: 'op',
        op_type: 'point.reorder',
        resource_id: NIL_UUID,
        resource_version: 0,
        client_op_id: crypto.randomUUID(),
        payload: { ordered_point_ids: orderedIds, versions },
      })
    },
    [send, points, connected, showToast],
  )

  const addConnection = useCallback(
    (fromId: string, toId: string, mode = 'walking') => {
      if (!connected) {
        showToast(DISCONNECTED_MESSAGE, 'error')
        return
      }
      const clientOpId = crypto.randomUUID()
      const tempId = `temp-${clientOpId}`
      pendingAdds.current.set(clientOpId, tempId)

      const optimistic = {
        id: tempId,
        from_point_id: fromId,
        to_point_id: toId,
        mode,
        resource_version: 0,
      } as PlanConnectionDto
      setConnections(prev => [...prev, optimistic])

      send({
        type: 'op',
        op_type: 'connection.add',
        resource_id: NIL_UUID,
        resource_version: 0,
        client_op_id: clientOpId,
        payload: { from_point_id: fromId, to_point_id: toId, mode },
      })
    },
    [send, connected, showToast],
  )

  const deleteConnection = useCallback(
    (connectionId: string) => {
      if (!connected) {
        showToast(DISCONNECTED_MESSAGE, 'error')
        return
      }
      const version = connections.find(c => c.id === connectionId)?.resource_version ?? 0
      setConnections(prev => prev.filter(c => c.id !== connectionId))

      send({
        type: 'op',
        op_type: 'connection.delete',
        resource_id: connectionId,
        resource_version: version,
        client_op_id: crypto.randomUUID(),
        payload: {},
      })
    },
    [send, connections, connected, showToast],
  )

  const updateConnectionMode = useCallback(
    (connectionId: string, mode: string) => {
      if (!connected) {
        showToast(DISCONNECTED_MESSAGE, 'error')
        return
      }
      const version = connections.find(c => c.id === connectionId)?.resource_version ?? 0
      setConnections(prev =>
        prev.map(c =>
          c.id === connectionId ? { ...c, mode: mode as PlanConnectionDto['mode'] } : c,
        ),
      )

      send({
        type: 'op',
        op_type: 'connection.update_mode',
        resource_id: connectionId,
        resource_version: version,
        client_op_id: crypto.randomUUID(),
        payload: { mode },
      })
    },
    [send, connections, connected, showToast],
  )

  const updatePlan = useCallback(
    (updates: Partial<TripPlan>) => {
      if (!connected) {
        showToast(DISCONNECTED_MESSAGE, 'error')
        return
      }
      if (!plan) return
      const targetId = plan.id
      const version = plan.resource_version
      setPlan(prev => (prev ? { ...prev, ...updates } : prev))

      send({
        type: 'op',
        op_type: 'plan.update',
        resource_id: targetId,
        resource_version: version,
        client_op_id: crypto.randomUUID(),
        payload: updates,
      })
    },
    [send, plan, connected, showToast],
  )

  const setFocus = useCallback(
    (pointId: string | null) => {
      send({ type: 'presence', focus: pointId })
    },
    [send],
  )

  return {
    plan,
    points,
    connections,
    usersOnline,
    connected,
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
  }
}
