// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useCollab } from './use-collab'
import * as webSocketHook from './use-collab-websocket'

vi.mock('./use-collab-websocket')

// useCollab calls useToast() to warn when an edit is attempted while the socket
// is down. Mock it so the hook can render without a real ToastProvider and so we
// can assert what (if anything) was surfaced to the user.
const mockShowToast = vi.fn()
vi.mock('../components/toast-context', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}))

// The wire contract these tests assert against is the *real* backend contract
// defined in `backend/crates/api-server/src/collab/message.rs`:
//   - Every op_ack is broadcast to ALL clients (including the originator).
//   - `point.add` / `connection.add` acks carry the server-generated id in
//     `resource_id`; the optimistic temp entity is correlated back to its ack
//     via the echoed `client_op_id`.
//   - update / delete / plan.update acks carry the real `resource_id`.
describe('useCollab', () => {
  let mockSend: ReturnType<typeof vi.fn>
  let onMessageCallback: (data: unknown) => void

  // Pull the client_op_id the hook generated for the Nth op it sent.
  const clientOpIdOfSend = (index = 0) => mockSend.mock.calls[index][0].client_op_id as string

  // Swap the mocked socket's `connected` flag; call before renderHook.
  const setConnected = (connected: boolean) => {
    vi.mocked(webSocketHook.useCollabWebSocket).mockImplementation((_planId, _token, options) => {
      onMessageCallback = options?.onMessage ?? (() => {})
      return {
        connected,
        send: mockSend as (message: unknown) => void,
        retryCount: 0,
        reconnect: () => {},
        terminalCloseReason: null,
      }
    })
  }

  beforeEach(() => {
    mockSend = vi.fn()
    mockShowToast.mockClear()
    setConnected(true)
  })

  it('should initialize with empty state', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))
    expect(result.current.plan).toBeNull()
    expect(result.current.points).toEqual([])
    expect(result.current.connections).toEqual([])
    expect(result.current.usersOnline).toEqual([])
  })

  it('should update state on init message', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123', title: 'Test' },
        points: [{ id: 'point-1' }],
        connections: [],
        users_online: [{ user_id: 'user-1', display_name: 'Alice' }],
      })
    })

    expect(result.current.plan?.title).toBe('Test')
    expect(result.current.points).toHaveLength(1)
    expect(result.current.usersOnline).toHaveLength(1)
  })

  it('should send op and update optimistically on addPoint', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      result.current.addPoint({ name: 'New Point', latitude: 0, longitude: 0 })
    })

    expect(mockSend).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'op',
        op_type: 'point.add',
        client_op_id: expect.any(String),
      }),
    )
    // resource_id must be a valid UUID (nil UUID here) — the backend rejects
    // any op whose resource_id is not a UUID.
    expect(mockSend.mock.calls[0][0].resource_id).toBe('00000000-0000-0000-0000-000000000000')
    expect(result.current.points).toHaveLength(1)
    expect(result.current.points[0].name).toBe('New Point')
  })

  it('should reconcile the optimistic point on op_ack via client_op_id', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      result.current.addPoint({ name: 'Test' })
    })
    const clientOpId = clientOpIdOfSend(0)

    // Server echoes the client_op_id and returns the REAL id in resource_id.
    act(() => {
      onMessageCallback({
        type: 'op_ack',
        op_type: 'point.add',
        client_op_id: clientOpId,
        resource_id: 'real-id',
        result: { id: 'real-id', name: 'Test', resource_version: 2 },
        resource_version: 2,
      })
    })

    expect(result.current.points).toHaveLength(1)
    expect(result.current.points[0].id).toBe('real-id')
    expect(result.current.points[0].resource_version).toBe(2)
  })

  it('should insert a point from another user\'s add ack', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    // An add originated by a different client: unknown client_op_id, real id.
    act(() => {
      onMessageCallback({
        type: 'op_ack',
        op_type: 'point.add',
        client_op_id: 'someone-elses-op',
        resource_id: 'remote-id',
        result: { id: 'remote-id', name: 'Remote', resource_version: 1 },
        resource_version: 1,
      })
    })

    expect(result.current.points).toHaveLength(1)
    expect(result.current.points[0].id).toBe('remote-id')
  })

  it('should apply a point.update ack by resource_id', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123' },
        points: [{ id: 'point-1', name: 'Original', resource_version: 1 }],
        connections: [],
        users_online: [],
      })
    })

    act(() => {
      onMessageCallback({
        type: 'op_ack',
        op_type: 'point.update',
        client_op_id: 'op-x',
        resource_id: 'point-1',
        result: { id: 'point-1', name: 'Renamed', resource_version: 2 },
        resource_version: 2,
      })
    })

    expect(result.current.points[0].name).toBe('Renamed')
    expect(result.current.points[0].resource_version).toBe(2)
  })

  it('should remove a point on point.delete ack', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123' },
        points: [{ id: 'point-1' }, { id: 'point-2' }],
        connections: [],
        users_online: [],
      })
    })

    act(() => {
      onMessageCallback({
        type: 'op_ack',
        op_type: 'point.delete',
        client_op_id: 'op-d',
        resource_id: 'point-1',
        result: { deleted: true },
        resource_version: 0,
      })
    })

    expect(result.current.points).toHaveLength(1)
    expect(result.current.points[0].id).toBe('point-2')
  })

  it('should handle op_reject with partial merge', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123' },
        points: [{ id: 'point-1', name: 'Original', resource_version: 1 }],
        connections: [],
        users_online: [],
      })
    })

    act(() => {
      result.current.updatePoint('point-1', { name: 'Updated' })
    })
    expect(result.current.points[0].name).toBe('Updated')

    act(() => {
      onMessageCallback({
        type: 'op_reject',
        op_type: 'point.update',
        client_op_id: clientOpIdOfSend(0),
        resource_id: 'point-1',
        reason: 'version_conflict',
        current: { id: 'point-1', name: 'Conflict', resource_version: 2 },
      })
    })

    expect(result.current.points[0].name).toBe('Conflict')
    expect(result.current.points[0].resource_version).toBe(2)
  })

  it('should roll back an optimistic add on op_reject', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      result.current.addPoint({ name: 'Doomed' })
    })
    expect(result.current.points).toHaveLength(1)

    act(() => {
      onMessageCallback({
        type: 'op_reject',
        op_type: 'point.add',
        client_op_id: clientOpIdOfSend(0),
        resource_id: '00000000-0000-0000-0000-000000000000',
        reason: 'validation',
        current: null,
      })
    })

    expect(result.current.points).toHaveLength(0)
  })

  it('should send a valid nil UUID resource_id for reorder', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123' },
        points: [
          { id: 'point-1', sort_order: 0, resource_version: 1 },
          { id: 'point-2', sort_order: 1, resource_version: 1 },
        ],
        connections: [],
        users_online: [],
      })
    })

    act(() => {
      result.current.reorderPoints(['point-2', 'point-1'])
    })

    const msg = mockSend.mock.calls[0][0]
    expect(msg.op_type).toBe('point.reorder')
    expect(msg.resource_id).toBe('00000000-0000-0000-0000-000000000000')
    expect(msg.payload.ordered_point_ids).toEqual(['point-2', 'point-1'])
    // Optimistic reorder is applied immutably.
    expect(result.current.points.find(p => p.id === 'point-2')?.sort_order).toBe(0)
    expect(result.current.points.find(p => p.id === 'point-1')?.sort_order).toBe(1)
  })

  it('should apply ordered_point_ids from a point.reorder ack (H2)', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    // A peer's reorder: this client never sent the op, so it must learn the new
    // order from the ack's ordered_point_ids.
    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123' },
        points: [
          { id: 'point-1', sort_order: 0, resource_version: 1 },
          { id: 'point-2', sort_order: 1, resource_version: 1 },
        ],
        connections: [],
        users_online: [],
      })
    })

    act(() => {
      onMessageCallback({
        type: 'op_ack',
        op_type: 'point.reorder',
        client_op_id: 'peer-op',
        resource_id: '00000000-0000-0000-0000-000000000000',
        result: { reordered: true, ordered_point_ids: ['point-2', 'point-1'] },
        resource_version: 0,
      })
    })

    expect(result.current.points.find(p => p.id === 'point-2')?.sort_order).toBe(0)
    expect(result.current.points.find(p => p.id === 'point-1')?.sort_order).toBe(1)
  })

  // Regression: reorder bumps each moved point's resource_version server-side.
  // The ack now carries point_versions so peers update their cached versions;
  // without this, a peer's next edit of a reordered point hits spurious
  // VersionConflict because its cached version is stale.
  it('should apply point_versions from a point.reorder ack', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123' },
        points: [
          { id: 'point-1', sort_order: 0, resource_version: 1 },
          { id: 'point-2', sort_order: 1, resource_version: 2 },
        ],
        connections: [],
        users_online: [],
      })
    })

    act(() => {
      onMessageCallback({
        type: 'op_ack',
        op_type: 'point.reorder',
        client_op_id: 'peer-op',
        resource_id: '00000000-0000-0000-0000-000000000000',
        result: {
          reordered: true,
          ordered_point_ids: ['point-2', 'point-1'],
          point_versions: { 'point-1': 5, 'point-2': 6 },
        },
        resource_version: 0,
      })
    })

    // sort_order updated as before.
    expect(result.current.points.find(p => p.id === 'point-2')?.sort_order).toBe(0)
    expect(result.current.points.find(p => p.id === 'point-1')?.sort_order).toBe(1)
    // resource_version updated from point_versions.
    expect(result.current.points.find(p => p.id === 'point-1')?.resource_version).toBe(5)
    expect(result.current.points.find(p => p.id === 'point-2')?.resource_version).toBe(6)
  })

  it('should toast a version_conflict reject (M1)', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123' },
        points: [{ id: 'point-1', name: 'Original', resource_version: 1 }],
        connections: [],
        users_online: [],
      })
    })

    act(() => {
      result.current.updatePoint('point-1', { name: 'Updated' })
    })
    mockShowToast.mockClear()

    act(() => {
      onMessageCallback({
        type: 'op_reject',
        op_type: 'point.update',
        client_op_id: clientOpIdOfSend(0),
        resource_id: 'point-1',
        reason: 'version_conflict',
        current: { id: 'point-1', name: 'Conflict', resource_version: 2 },
      })
    })

    expect(mockShowToast).toHaveBeenCalledWith('内容已被他人修改', 'error')
  })

  it('should re-add a deleted point on point.delete reject (M2)', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123' },
        points: [{ id: 'point-1', name: 'Keep', resource_version: 3 }],
        connections: [],
        users_online: [],
      })
    })

    act(() => {
      result.current.deletePoint('point-1')
    })
    expect(result.current.points).toHaveLength(0)

    act(() => {
      onMessageCallback({
        type: 'op_reject',
        op_type: 'point.delete',
        client_op_id: clientOpIdOfSend(0),
        resource_id: 'point-1',
        reason: 'forbidden',
        current: null,
      })
    })

    expect(result.current.points).toHaveLength(1)
    expect(result.current.points[0].id).toBe('point-1')
    expect(mockShowToast).toHaveBeenCalledWith('没有编辑权限', 'error')
  })

  it('should restore the prior order on point.reorder reject (M2)', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123' },
        points: [
          { id: 'point-1', sort_order: 0, resource_version: 1 },
          { id: 'point-2', sort_order: 1, resource_version: 1 },
        ],
        connections: [],
        users_online: [],
      })
    })

    act(() => {
      result.current.reorderPoints(['point-2', 'point-1'])
    })
    // Optimistic order applied.
    expect(result.current.points.find(p => p.id === 'point-2')?.sort_order).toBe(0)

    act(() => {
      onMessageCallback({
        type: 'op_reject',
        op_type: 'point.reorder',
        client_op_id: clientOpIdOfSend(0),
        resource_id: '00000000-0000-0000-0000-000000000000',
        reason: 'forbidden',
        current: null,
      })
    })

    // Prior order restored.
    expect(result.current.points.find(p => p.id === 'point-1')?.sort_order).toBe(0)
    expect(result.current.points.find(p => p.id === 'point-2')?.sort_order).toBe(1)
  })

  it('should send a refresh message (H2)', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      result.current.refresh()
    })

    expect(mockSend).toHaveBeenCalledWith({ type: 'refresh' })
  })

  it('should reconcile connection.add ack without duplicating', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      result.current.addConnection('from-1', 'to-1')
    })
    expect(result.current.connections).toHaveLength(1)
    const clientOpId = clientOpIdOfSend(0)

    act(() => {
      onMessageCallback({
        type: 'op_ack',
        op_type: 'connection.add',
        client_op_id: clientOpId,
        resource_id: 'conn-real',
        result: { id: 'conn-real', from_point_id: 'from-1', to_point_id: 'to-1', resource_version: 1 },
        resource_version: 1,
      })
    })

    expect(result.current.connections).toHaveLength(1)
    expect(result.current.connections[0].id).toBe('conn-real')
  })

  it('should update a user focus on presence message', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123' },
        points: [],
        connections: [],
        users_online: [
          { user_id: 'user-1', display_name: 'Alice', color: '#fff', focus: null },
        ],
      })
    })

    act(() => {
      onMessageCallback({
        type: 'presence',
        user_id: 'user-1',
        display_name: 'Alice',
        focus: 'point-9',
      })
    })

    expect(result.current.usersOnline[0].focus).toBe('point-9')
  })

  it('should replace the roster on user_joined / user_left', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'user_joined',
        user_id: 'user-2',
        display_name: 'Bob',
        users_online: [
          { user_id: 'user-1', display_name: 'Alice', color: '#fff', focus: null },
          { user_id: 'user-2', display_name: 'Bob', color: '#000', focus: null },
        ],
      })
    })
    expect(result.current.usersOnline).toHaveLength(2)

    act(() => {
      onMessageCallback({
        type: 'user_left',
        user_id: 'user-2',
        display_name: 'Bob',
        users_online: [{ user_id: 'user-1', display_name: 'Alice', color: '#fff', focus: null }],
      })
    })
    expect(result.current.usersOnline).toHaveLength(1)
    expect(result.current.usersOnline[0].user_id).toBe('user-1')
  })

  // Regression: `resource_version` must be read from current state, not smuggled
  // out of a setState updater. When a second op is dispatched on the same state
  // hook in the same tick, React defers the first updater (no eager-state
  // bailout), so a smuggled value would still be its initial 0 — producing a
  // spurious version_conflict reject on the backend's optimistic-concurrency check.
  it('should send the real resource_version for back-to-back updatePoint calls', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123' },
        points: [{ id: 'point-1', name: 'Original', resource_version: 5 }],
        connections: [],
        users_online: [],
      })
    })

    // Two synchronous dispatches on the same `points` hook in one tick.
    act(() => {
      result.current.updatePoint('point-1', { name: 'A' })
      result.current.updatePoint('point-1', { name: 'B' })
    })

    // Both ops must carry the server-known version (5), never a stale 0.
    expect(mockSend.mock.calls[0][0].resource_version).toBe(5)
    expect(mockSend.mock.calls[1][0].resource_version).toBe(5)
  })

  it('should send the real resource_version for concurrent plan / connection ops', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123', title: 'T', resource_version: 7 },
        points: [],
        connections: [{ id: 'conn-1', mode: 'walking', resource_version: 3 }],
        users_online: [],
      })
    })

    act(() => {
      result.current.updatePlan({ title: 'X' })
      result.current.updateConnectionMode('conn-1', 'driving')
    })

    const planOp = mockSend.mock.calls.find(c => c[0].op_type === 'plan.update')![0]
    const connOp = mockSend.mock.calls.find(c => c[0].op_type === 'connection.update_mode')![0]
    expect(planOp.resource_version).toBe(7)
    expect(connOp.resource_version).toBe(3)
  })

  it('should send per-point versions in reorder even when dispatched after another op', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      onMessageCallback({
        type: 'init',
        plan: { id: 'plan-123' },
        points: [
          { id: 'point-1', sort_order: 0, resource_version: 4 },
          { id: 'point-2', sort_order: 1, resource_version: 6 },
        ],
        connections: [],
        users_online: [],
      })
    })

    act(() => {
      result.current.updatePoint('point-1', { name: 'A' })
      result.current.reorderPoints(['point-2', 'point-1'])
    })

    const reorderOp = mockSend.mock.calls.find(c => c[0].op_type === 'point.reorder')![0]
    expect(reorderOp.payload.versions).toEqual({ 'point-1': 4, 'point-2': 6 })
  })

  it('should send presence op on setFocus', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

    act(() => {
      result.current.setFocus('point-5')
    })
    expect(mockSend).toHaveBeenCalledWith({ type: 'presence', focus: 'point-5' })

    act(() => {
      result.current.setFocus(null)
    })
    expect(mockSend).toHaveBeenCalledWith({ type: 'presence', focus: null })
  })

  it('applies state_change upsert/remove and undo_state (undo/redo)', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))
    act(() => {
      onMessageCallback({ type: 'init', plan: { id: 'plan-123' },
        points: [{ id: 'p1', name: 'A', resource_version: 1 }], connections: [], users_online: [] })
    })
    // undo_state drives flags
    act(() => onMessageCallback({ type: 'undo_state', can_undo: true, can_redo: false }))
    expect(result.current.canUndo).toBe(true)
    expect(result.current.canRedo).toBe(false)
    // state_change remove drops the point
    act(() => onMessageCallback({ type: 'state_change',
      changes: [{ entity_type: 'point', entity_id: 'p1', action: 'remove', entity: null }] }))
    expect(result.current.points.find(p => p.id === 'p1')).toBeUndefined()
    // state_change upsert re-adds it
    act(() => onMessageCallback({ type: 'state_change',
      changes: [{ entity_type: 'point', entity_id: 'p1', action: 'upsert',
        entity: { id: 'p1', name: 'A', resource_version: 3 } }] }))
    expect(result.current.points.find(p => p.id === 'p1')?.resource_version).toBe(3)
  })

  it('undo() and redo() send frames when connected', () => {
    const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))
    act(() => { result.current.undo(); result.current.redo() })
    expect(mockSend).toHaveBeenCalledWith({ type: 'undo' })
    expect(mockSend).toHaveBeenCalledWith({ type: 'redo' })
  })

  // Regression (H1): while the socket is down, mutations must NOT apply an
  // optimistic update. send() drops the op silently, so an optimistic change
  // would look saved and then get clobbered by the next `init` on reconnect —
  // silently losing the user's edit. Each mutation instead no-ops and toasts.
  describe('when disconnected', () => {
    const seedInit = () => {
      act(() => {
        onMessageCallback({
          type: 'init',
          plan: { id: 'plan-123', title: 'T', resource_version: 1 },
          points: [{ id: 'point-1', name: 'Original', sort_order: 0, resource_version: 1 }],
          connections: [{ id: 'conn-1', mode: 'walking', resource_version: 1 }],
          users_online: [],
        })
      })
    }

    it('addPoint: no optimistic update, no send, toasts', () => {
      setConnected(false)
      const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))

      act(() => {
        result.current.addPoint({ name: 'Lost edit' })
      })

      expect(result.current.points).toHaveLength(0)
      expect(mockSend).not.toHaveBeenCalled()
      expect(mockShowToast).toHaveBeenCalledWith('连接已断开，修改未保存', 'error')
    })

    it('updatePoint: leaves existing point untouched, no send, toasts', () => {
      setConnected(false)
      const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))
      seedInit()

      act(() => {
        result.current.updatePoint('point-1', { name: 'Renamed' })
      })

      expect(result.current.points[0].name).toBe('Original')
      expect(mockSend).not.toHaveBeenCalled()
      expect(mockShowToast).toHaveBeenCalledWith('连接已断开，修改未保存', 'error')
    })

    it('deletePoint: does not remove the point, no send, toasts', () => {
      setConnected(false)
      const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))
      seedInit()

      act(() => {
        result.current.deletePoint('point-1')
      })

      expect(result.current.points).toHaveLength(1)
      expect(mockSend).not.toHaveBeenCalled()
      expect(mockShowToast).toHaveBeenCalledWith('连接已断开，修改未保存', 'error')
    })

    it('reorderPoints: leaves order untouched, no send, toasts', () => {
      setConnected(false)
      const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))
      seedInit()

      act(() => {
        result.current.reorderPoints(['point-1'])
      })

      expect(result.current.points[0].sort_order).toBe(0)
      expect(mockSend).not.toHaveBeenCalled()
      expect(mockShowToast).toHaveBeenCalledWith('连接已断开，修改未保存', 'error')
    })

    it('addConnection: no optimistic update, no send, toasts', () => {
      setConnected(false)
      const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))
      seedInit()

      act(() => {
        result.current.addConnection('from-1', 'to-1')
      })

      expect(result.current.connections).toHaveLength(1)
      expect(mockSend).not.toHaveBeenCalled()
      expect(mockShowToast).toHaveBeenCalledWith('连接已断开，修改未保存', 'error')
    })

    it('deleteConnection: does not remove, no send, toasts', () => {
      setConnected(false)
      const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))
      seedInit()

      act(() => {
        result.current.deleteConnection('conn-1')
      })

      expect(result.current.connections).toHaveLength(1)
      expect(mockSend).not.toHaveBeenCalled()
      expect(mockShowToast).toHaveBeenCalledWith('连接已断开，修改未保存', 'error')
    })

    it('updateConnectionMode: leaves mode untouched, no send, toasts', () => {
      setConnected(false)
      const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))
      seedInit()

      act(() => {
        result.current.updateConnectionMode('conn-1', 'driving')
      })

      expect(result.current.connections[0].mode).toBe('walking')
      expect(mockSend).not.toHaveBeenCalled()
      expect(mockShowToast).toHaveBeenCalledWith('连接已断开，修改未保存', 'error')
    })

    it('updatePlan: leaves plan untouched, no send, toasts', () => {
      setConnected(false)
      const { result } = renderHook(() => useCollab('plan-123', 'token-abc'))
      seedInit()

      act(() => {
        result.current.updatePlan({ title: 'New Title' })
      })

      expect(result.current.plan?.title).toBe('T')
      expect(mockSend).not.toHaveBeenCalled()
      expect(mockShowToast).toHaveBeenCalledWith('连接已断开，修改未保存', 'error')
    })
  })
})
