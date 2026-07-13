import { useCallback, useRef, useState } from 'react'
import { useCollabWebSocket } from './use-collab-websocket'
import { useToast } from '../components/toast-context'
import type { TripPlan } from '../types/api'
import type { PlanPoint } from '../api/points'
import type { PlanConnectionDto } from '../api/connections'
import type { RouteMode } from '../utils/constants'
import { randomId } from '../utils/random-id'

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
  terminalCloseReason: string | null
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
  /** Ask the server to reload the plan and broadcast a fresh `init` to *every*
   *  client in the room. Used after an out-of-band REST batch (e.g. AI adopt) so
   *  peers reconcile too, not just the writer's own socket. */
  refresh: () => void
  /** Ask the server to undo the acting user's last reversible op. No-op when
   *  `canUndo` is false; rejected with `stale_undo` if another user edited the
   *  affected entity in the meantime. */
  undo: () => void
  /** Ask the server to redo the acting user's last undone op. No-op when
   *  `canRedo` is false. */
  redo: () => void
  /** True when the server reports the acting user has at least one op to undo. */
  canUndo: boolean
  /** True when the server reports the acting user has at least one op to redo. */
  canRedo: boolean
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

/** User-facing Chinese message for an `op_reject`, keyed by the backend's stable
 *  machine-readable reason code (see `handler.rs::reject_reason`). */
function rejectMessage(reason: string | undefined): string {
  switch (reason) {
    case 'version_conflict':
      return '内容已被他人修改'
    case 'forbidden':
      return '没有编辑权限'
    case 'validation':
      return '操作无效'
    case 'stale_undo':
      return '已被他人修改，无法撤回'
    default:
      // Includes deserialization failures reported as `invalid_payload: …`.
      return reason?.startsWith('invalid_payload') ? '操作无效' : '操作失败'
  }
}

export function useCollab(planId: string, token: string): UseCollabReturn {
  const { showToast } = useToast()
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [points, setPoints] = useState<PlanPoint[]>([])
  const [connections, setConnections] = useState<PlanConnectionDto[]>([])
  const [usersOnline, setUsersOnline] = useState<OnlineUser[]>([])
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)

  // client_op_id -> optimistic temp id, for correlating add acks/rejects.
  const pendingAdds = useRef<Map<string, string>>(new Map())
  // client_op_id -> rollback closure, restoring optimistic state that a reject
  // must undo for ops with no server `current` to merge (delete / reorder). A
  // successful ack clears the entry instead.
  const pendingRollbacks = useRef<Map<string, () => void>>(new Map())

  const handleOpAck = useCallback((data: any) => {
    const { op_type, resource_id, result, resource_version, client_op_id } = data

    // A successful ack makes any optimistic snapshot durable, so drop its rollback.
    if (client_op_id) pendingRollbacks.current.delete(client_op_id)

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
      case 'point.reorder': {
        // The ack carries the final ordered id list (H2). Apply it so remote
        // peers — which never saw the originator's optimistic reorder — pick up
        // the new order; the originator simply re-applies the same result.
        const orderedIds: string[] | undefined = result?.ordered_point_ids
        if (Array.isArray(orderedIds)) {
          const orderMap = new Map(orderedIds.map((id, index) => [id, index]))
          // Reorder bumps each moved point's resource_version server-side.
          // The ack carries the new per-point versions so peers don't hold
          // stale cached versions (which would cause spurious VersionConflict
          // on their next edit of a reordered point). Guard for old servers
          // that don't include point_versions yet.
          const pointVersions: Record<string, number> | undefined = result?.point_versions
          setPoints(prev =>
            prev.map(p => {
              const order = orderMap.get(p.id)
              if (order === undefined) return p
              const version = pointVersions ? pointVersions[p.id] : undefined
              return version !== undefined
                ? { ...p, sort_order: order, resource_version: version }
                : { ...p, sort_order: order }
            }),
          )
        }
        break
      }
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

  const handleOpReject = useCallback(
    (data: any) => {
      const { op_type, resource_id, current, client_op_id, reason } = data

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
        // M2: delete/reorder have no server `current` to merge — the optimistic
        // mutation already dropped the entity or rewrote sort_order. Replay the
        // captured snapshot to restore the pre-op state.
        case 'point.delete':
        case 'connection.delete':
        case 'point.reorder': {
          const rollback = pendingRollbacks.current.get(client_op_id)
          if (rollback) {
            pendingRollbacks.current.delete(client_op_id)
            rollback()
          }
          break
        }
      }

      // M1: tell the user why their change snapped back.
      showToast(rejectMessage(reason), 'error')
    },
    [showToast],
  )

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
        case 'state_change': {
          // Server-side undo/redo (or any authoritative mutation) broadcasts the
          // resulting entity deltas. Apply them idempotently so every client in
          // the room converges on the same snapshot regardless of which user
          // triggered the change.
          for (const change of data.changes ?? []) {
            const { entity_type, entity_id, action, entity } = change
            if (entity_type === 'point') {
              if (action === 'remove') {
                setPoints(prev => prev.filter(p => p.id !== entity_id))
              } else {
                setPoints(prev =>
                  prev.some(p => p.id === entity_id)
                    ? prev.map(p => (p.id === entity_id ? { ...p, ...entity } : p))
                    : [...prev, entity],
                )
              }
            } else if (entity_type === 'connection') {
              if (action === 'remove') {
                setConnections(prev => prev.filter(c => c.id !== entity_id))
              } else {
                setConnections(prev =>
                  prev.some(c => c.id === entity_id)
                    ? prev.map(c => (c.id === entity_id ? { ...c, ...entity } : c))
                    : [...prev, entity],
                )
              }
            } else if (entity_type === 'plan') {
              // Plan has no remove action — only upsert merges fields onto the
              // existing plan; a null plan would be a protocol error we ignore.
              if (action === 'upsert') {
                setPlan(prev => (prev ? { ...prev, ...entity } : entity))
              }
            }
          }
          break
        }
        case 'undo_state':
          // Per-user flags; only the acting user receives this frame after each
          // op / undo / redo that mutates their personal undo stack.
          setCanUndo(!!data.can_undo)
          setCanRedo(!!data.can_redo)
          break
      }
    },
    [handleOpAck, handleOpReject],
  )

  const { connected, send, reconnect, terminalCloseReason } = useCollabWebSocket(planId, token, { onMessage })

  const addPoint = useCallback(
    (point: Partial<PlanPoint>) => {
      if (!connected) {
        showToast(DISCONNECTED_MESSAGE, 'error')
        return
      }
      const clientOpId = randomId()
      const tempId = `temp-${clientOpId}`
      pendingAdds.current.set(clientOpId, tempId)

      const optimistic: PlanPoint = {
        plan_id: '',
        day_index: 0,
        sort_order: 0,
        name: '',
        address: null,
        amap_poi_id: null,
        city: null,
        point_type: null,
        longitude: 0,
        latitude: 0,
        stay_minutes: null,
        tags: [],
        photos: [],
        note: null,
        created_by: '',
        created_at: '',
        updated_at: '',
        ...point,
        id: tempId,
        resource_version: 0,
      }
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
        client_op_id: randomId(),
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
      const removed = points.find(p => p.id === pointId)
      const version = removed?.resource_version ?? 0
      const clientOpId = randomId()
      setPoints(prev => prev.filter(p => p.id !== pointId))

      // M2: a reject must re-add the point the optimistic delete removed.
      if (removed) {
        pendingRollbacks.current.set(clientOpId, () => {
          setPoints(prev => (prev.some(p => p.id === removed.id) ? prev : [...prev, removed]))
        })
      }

      send({
        type: 'op',
        op_type: 'point.delete',
        resource_id: pointId,
        resource_version: version,
        client_op_id: clientOpId,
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

      // M2: snapshot the prior sort_order so a reject can restore it.
      const prevOrder = points.map(p => [p.id, p.sort_order] as const)
      const clientOpId = randomId()

      setPoints(prev =>
        prev.map(p => {
          const order = orderMap.get(p.id)
          return order === undefined ? p : { ...p, sort_order: order }
        }),
      )

      pendingRollbacks.current.set(clientOpId, () => {
        const restore = new Map(prevOrder)
        setPoints(prev =>
          prev.map(p => (restore.has(p.id) ? { ...p, sort_order: restore.get(p.id)! } : p)),
        )
      })

      send({
        type: 'op',
        op_type: 'point.reorder',
        resource_id: NIL_UUID,
        resource_version: 0,
        client_op_id: clientOpId,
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
      const clientOpId = randomId()
      const tempId = `temp-${clientOpId}`
      pendingAdds.current.set(clientOpId, tempId)

      const optimistic: PlanConnectionDto = {
        plan_id: '',
        from_point_id: fromId,
        to_point_id: toId,
        mode: mode as RouteMode,
        created_by: '',
        created_at: '',
        updated_at: '',
        id: tempId,
        resource_version: 0,
      }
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
      const removed = connections.find(c => c.id === connectionId)
      const version = removed?.resource_version ?? 0
      const clientOpId = randomId()
      setConnections(prev => prev.filter(c => c.id !== connectionId))

      // M2: a reject must re-add the connection the optimistic delete removed.
      if (removed) {
        pendingRollbacks.current.set(clientOpId, () => {
          setConnections(prev =>
            prev.some(c => c.id === removed.id) ? prev : [...prev, removed],
          )
        })
      }

      send({
        type: 'op',
        op_type: 'connection.delete',
        resource_id: connectionId,
        resource_version: version,
        client_op_id: clientOpId,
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
        client_op_id: randomId(),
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
        client_op_id: randomId(),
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

  // Request a room-wide re-init after an out-of-band REST batch. The server
  // reloads the plan and broadcasts a fresh `init` to everyone (including us).
  const refresh = useCallback(() => {
    send({ type: 'refresh' })
  }, [send])

  const undo = useCallback(() => {
    if (!connected) {
      showToast(DISCONNECTED_MESSAGE, 'error')
      return
    }
    send({ type: 'undo' })
  }, [send, connected, showToast])

  const redo = useCallback(() => {
    if (!connected) {
      showToast(DISCONNECTED_MESSAGE, 'error')
      return
    }
    send({ type: 'redo' })
  }, [send, connected, showToast])

  return {
    plan,
    points,
    connections,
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
  }
}
