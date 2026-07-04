import { groupByDay } from '../../utils/group-by-day'
import type { PlanPoint, CreatePointRequest } from '../../api/points'
import type { AiPlanOption } from '../../api/ai'
import type { TripPlan } from '../../types/api'
import Modal from '../Modal'

interface ConfirmModalsProps {
  plan: TripPlan | null
  points: PlanPoint[]
  pendingMapPoint: { longitude: number; latitude: number; city?: string } | null
  newPointName: string
  deletePointTarget: PlanPoint | null
  deleteDayTarget: number | null
  deleteConnectionTarget: string | null
  adoptTarget: AiPlanOption | null
  onAddPoint: () => void
  onDeletePoint: () => void
  onDeleteDay: (dayIndex: number) => void
  onDeleteConnection: () => void
  onAdoptPlan: () => void
  onCancelAddPoint: () => void
  onCancelDeletePoint: () => void
  onCancelDeleteDay: () => void
  onCancelDeleteConnection: () => void
  onCancelAdoptPlan: () => void
  onNewPointNameChange: (name: string) => void
}

export function ConfirmModals({
  plan,
  points,
  pendingMapPoint,
  newPointName,
  deletePointTarget,
  deleteDayTarget,
  deleteConnectionTarget,
  adoptTarget,
  onAddPoint,
  onDeletePoint,
  onDeleteDay,
  onDeleteConnection,
  onAdoptPlan,
  onCancelAddPoint,
  onCancelDeletePoint,
  onCancelDeleteDay,
  onCancelDeleteConnection,
  onCancelAdoptPlan,
  onNewPointNameChange,
}: ConfirmModalsProps) {
  return (
    <>
      {pendingMapPoint && (
        <Modal
          title="添加标点"
          confirmText="添加"
          confirmDisabled={!newPointName.trim()}
          onConfirm={onAddPoint}
          onCancel={onCancelAddPoint}
        >
          <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
            标点名称
            <input
              className="input-field"
              value={newPointName}
              onChange={e => onNewPointNameChange(e.target.value)}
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
          onConfirm={onDeletePoint}
          onCancel={onCancelDeletePoint}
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
                onDeleteDay(deleteDayTarget)
                onCancelDeleteDay()
              }}
              onCancel={onCancelDeleteDay}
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
          onConfirm={onDeleteConnection}
          onCancel={onCancelDeleteConnection}
        >
          <p style={{ color: 'var(--pencil)', fontSize: 14, lineHeight: 1.7 }}>删除后可以重新选择两个标点建立连线。</p>
        </Modal>
      )}

      {adoptTarget && (
        <Modal
          title="采用整套方案"
          confirmText={`采用 · 写入 ${adoptTarget.points.length} 个点`}
          onConfirm={onAdoptPlan}
          onCancel={onCancelAdoptPlan}
        >
          <p style={{ color: 'var(--pencil)', fontSize: 14, lineHeight: 1.7 }}>
            将「{adoptTarget.title}」的 {adoptTarget.points.length} 个点位写入行程，已在行程中的重复地点会自动跳过。
          </p>
        </Modal>
      )}
    </>
  )
}
