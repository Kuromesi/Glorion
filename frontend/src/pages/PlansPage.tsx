import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { plansApi } from '../api/plans'
import { usePlans, usePlansCache } from '../hooks/use-plans'
import type { TripPlan } from '../types/api'
import { useAuthStore } from '../stores/auth-store'
import Modal from '../components/Modal'
import { useToast } from '../components/toast-context'
import { greeting } from '../utils/greeting'
import { PlanListSkeleton } from '../components/Skeleton'
import PlanJournalCard from '../components/plans/PlanJournalCard'
import './tab-page.css'
import './PlansPage.css'

export default function PlansPage() {
  const { data: plans = [], isLoading: loading, isError } = usePlans()
  const { prepend, remove } = usePlansCache()
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [createTitle, setCreateTitle] = useState('')
  const [createCity, setCreateCity] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<TripPlan | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const { showToast } = useToast()

  useEffect(() => {
    if (isError) showToast('规划列表加载失败', 'error')
  }, [isError, showToast])

  const handleCreate = async () => {
    const title = createTitle.trim()
    const city = createCity.trim()
    if (title && city && !isCreating) {
      setIsCreating(true)
      try {
        const { data } = await plansApi.create({ title, destination_city: city })
        prepend(data.data)
        setCreateTitle('')
        setCreateCity('')
        setShowCreateModal(false)
        showToast('规划已创建', 'success')
      } catch {
        showToast('创建规划失败', 'error')
      } finally {
        setIsCreating(false)
      }
    }
  }

  const handleDelete = (id: string) => {
    const plan = plans.find(p => p.id === id)
    if (plan) setDeleteTarget(plan)
  }

  const confirmDelete = async () => {
    if (!deleteTarget || isDeleting) return
    setIsDeleting(true)
    try {
      await plansApi.delete(deleteTarget.id)
      remove(deleteTarget.id)
      setDeleteTarget(null)
      showToast('规划已删除', 'success')
    } catch {
      showToast('删除规划失败', 'error')
    } finally {
      setIsDeleting(false)
    }
  }

  const initial = (user?.display_name || '用')[0]

  return (
    <main className="tab-page plans-page">
      <div className="tab-page__shell">
        <header className="plans-page__header">
          <div className="tab-page__head">
            <div>
              <p className="tab-page__kicker">{greeting()}</p>
              <h1 className="tab-page__title">我的规划</h1>
            </div>
            <div className="tab-page__avatar" aria-label="当前用户">
              {initial}
            </div>
          </div>
          <div className="plans-page__actions">
            <span className="plans-page__count">
              <strong>{loading ? '—' : plans.length}</strong> 个规划
            </span>
            <button
              type="button"
              className="plans-page__create"
              aria-label="新建规划"
              onClick={() => setShowCreateModal(true)}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M10 4v12M4 10h12" />
              </svg>
              新建
            </button>
          </div>
        </header>

        {loading ? (
          <PlanListSkeleton count={3} />
        ) : plans.length === 0 ? (
          <div className="plans-page__empty">
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <path d="m5 10 11-5 16 6 11-5v32l-11 5-16-6-11 5zM16 5v32M32 11v32" />
              <path d="M21 19c4-4 7 4 11 0" />
            </svg>
            <p>还没有规划，点上方「新建」或右下角问 Glorion 开始</p>
          </div>
        ) : (
          <section className="plans-page__list" aria-label="规划列表">
            {plans.map((plan, index) => (
              <PlanJournalCard
                key={plan.id}
                plan={plan}
                featured={index === 0}
                index={index}
                isOwner={plan.owner_id === user?.id}
                onOpen={() => navigate(`/plans/${plan.id}/edit`)}
                onDelete={() => handleDelete(plan.id)}
              />
            ))}
          </section>
        )}

        {showCreateModal ? (
          <Modal
            title="创建规划"
            confirmText="创建"
            confirmDisabled={isCreating || !createTitle.trim() || !createCity.trim()}
            onConfirm={handleCreate}
            onCancel={() => setShowCreateModal(false)}
          >
            <div style={{ display: 'grid', gap: 12 }}>
              <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
                规划标题
                <input
                  className="input-field"
                  value={createTitle}
                  onChange={e => setCreateTitle(e.target.value)}
                  placeholder="例如：上海周末散步"
                />
              </label>
              <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
                目的地城市
                <input
                  className="input-field"
                  value={createCity}
                  onChange={e => setCreateCity(e.target.value)}
                  placeholder="例如：上海"
                />
              </label>
            </div>
          </Modal>
        ) : null}

        {deleteTarget ? (
          <Modal
            title="删除规划"
            confirmText="删除"
            destructive
            confirmDisabled={isDeleting}
            onConfirm={confirmDelete}
            onCancel={() => setDeleteTarget(null)}
          >
            <p style={{ color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.7 }}>
              删除后无法恢复：{deleteTarget.title}
            </p>
          </Modal>
        ) : null}
      </div>
    </main>
  )
}
