import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { plansApi } from '../api/plans'
import { usePlans, usePlansCache } from '../hooks/use-plans'
import type { TripPlan } from '../types/api'
import { useAuthStore } from '../stores/auth-store'
import Modal from '../components/Modal'
import AgentSheet from '../components/AgentSheet'
import { useToast } from '../components/toast-context'
import { useAgentLaunch } from '../hooks/use-agent-launch'
import { useReveal } from '../hooks/use-reveal'
import RevealText from '../components/RevealText'
import { greeting } from '../utils/greeting'
import { PlanListSkeleton } from '../components/Skeleton'
import PlanJournalCard from '../components/plans/PlanJournalCard'
import JourneyHero from '../components/plans/JourneyHero'
import { journeyPhaseFor } from '../components/plans/journey-phase'
import './tab-page.css'
import './PlansPage.css'

function todayLabel(now = new Date()): string {
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()]
  return `${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${week}`
}

function plansLead(plans: TripPlan[], ownerId: string | undefined, hasLiveJourney: boolean): string {
  const drafts = plans.filter(plan => plan.owner_id === ownerId && plan.visibility === 'private').length
  if (hasLiveJourney) {
    return `一段旅程正在进行，${drafts} 份草稿等你继续。`
  }
  if (plans.length === 0) return '从一句想法开始，把下一段旅程慢慢写下来。'
  return `${plans.length} 段旅程已经收好，${drafts} 份草稿等你继续。`
}

export default function PlansPage() {
  const { data: plans = [], isLoading: loading, isError } = usePlans()
  const { prepend, remove } = usePlansCache()
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [createTitle, setCreateTitle] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<TripPlan | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const { showToast } = useToast()
  const agent = useAgentLaunch()
  const revealRef = useReveal<HTMLDivElement>({ immediate: true })

  useEffect(() => {
    if (isError) showToast('规划列表加载失败', 'error')
  }, [isError, showToast])

  // The single in-progress / imminent owned trip earns the dark hero; it's then
  // lifted out of the ordinary list below so it isn't shown twice.
  const { heroPlan, heroPhase, listPlans } = useMemo(() => {
    for (const p of plans) {
      if (p.owner_id !== user?.id) continue
      const phase = journeyPhaseFor(p)
      if (phase) return { heroPlan: p, heroPhase: phase, listPlans: plans.filter(x => x.id !== p.id) }
    }
    return { heroPlan: null, heroPhase: null, listPlans: plans }
  }, [plans, user?.id])

  const handleCreate = async () => {
    const title = createTitle.trim()
    if (title && !isCreating) {
      setIsCreating(true)
      try {
        const { data } = await plansApi.create({ title })
        prepend(data.data)
        setCreateTitle('')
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
  const name = user?.display_name || '朋友'

  return (
    <main className="tab-page plans-page">
      <div className="tab-page__shell" ref={revealRef}>
        <header className="plans-page__header">
          <div className="plans-page__greet" data-reveal style={{ '--i': 0 } as CSSProperties}>
            <p className="plans-page__eyebrow">{todayLabel()}</p>
            <h1 className="plans-page__hello">
              <RevealText text={`${greeting()}，`} />
              <RevealText text={name} start={greeting().length + 1} />
            </h1>
            <p className="plans-page__lead">{plansLead(plans, user?.id, heroPhase?.live === true)}</p>
          </div>
          <div className="plans-page__avatar" aria-label="当前用户">
            {user?.avatar_url ? <img src={user.avatar_url} alt={`${user.display_name}的头像`} /> : initial}
          </div>
        </header>

        {heroPlan && heroPhase ? (
          <div data-reveal style={{ '--i': 1 } as CSSProperties}>
            <JourneyHero plan={heroPlan} phase={heroPhase} onOpen={() => navigate(`/plans/${heroPlan.id}/edit`)} />
          </div>
        ) : null}

        <button
          type="button"
          className="plans-page__ai"
          aria-label="让 Glorion 帮你规划 说一句想去哪，剩下的交给它"
          data-reveal
          style={{ '--i': 2 } as CSSProperties}
          onClick={agent.openSheet}
        >
          <span className="plans-page__ai-icon" aria-hidden>
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z" />
            </svg>
          </span>
          <span className="plans-page__ai-text">
            <b>让 Glorion 帮你规划</b>
            <span>说一句想去哪，剩下的交给它</span>
          </span>
          <span className="plans-page__ai-go" aria-hidden>
            →
          </span>
          <span className="plans-page__ai-orb" aria-hidden>
            ✦
          </span>
        </button>

        <div className="plans-page__secline" data-reveal style={{ '--i': 3 } as CSSProperties}>
          <h2>我的规划</h2>
          <span className="plans-page__count">{loading ? '—' : `${plans.length} 个`}</span>
          <button
            type="button"
            className="plans-page__new"
            aria-label="新建规划"
            onClick={() => setShowCreateModal(true)}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M10 4v12M4 10h12" />
            </svg>
            新建
          </button>
        </div>

        {loading ? (
          <PlanListSkeleton count={3} />
        ) : listPlans.length === 0 ? (
          <div className="plans-page__empty" data-reveal style={{ '--i': 4 } as CSSProperties}>
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <path d="m5 10 11-5 16 6 11-5v32l-11 5-16-6-11 5zM16 5v32M32 11v32" />
              <path d="M21 19c4-4 7 4 11 0" />
            </svg>
            <p>
              {heroPlan
                ? '暂无其他规划，点上方「新建」或问 Glorion 开始'
                : '还没有规划，点上方「新建」或问 Glorion 开始一段旅程'}
            </p>
          </div>
        ) : (
          <section className="plans-page__list" aria-label="规划列表">
            {listPlans.map((plan, index) => (
              <div key={plan.id} data-reveal style={{ '--i': 4 + index } as CSSProperties}>
                <PlanJournalCard
                  plan={plan}
                  featured={false}
                  index={index}
                  isOwner={plan.owner_id === user?.id}
                  onOpen={() => navigate(`/plans/${plan.id}/edit`)}
                  onDelete={() => handleDelete(plan.id)}
                />
              </div>
            ))}
          </section>
        )}

        {agent.open ? (
          <AgentSheet
            onSubmit={agent.submit}
            onClose={() => agent.setOpen(false)}
            submitting={agent.submitting}
            error={agent.error}
          />
        ) : null}

        {showCreateModal ? (
          <Modal
            title="创建规划"
            confirmText="创建"
            confirmDisabled={isCreating || !createTitle.trim()}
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
