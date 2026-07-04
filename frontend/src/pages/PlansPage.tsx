import { useEffect, useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { plansApi } from '../api/plans'
import type { TripPlan } from '../types/api'
import { useAuthStore } from '../stores/auth-store'
import TabBar from '../components/TabBar'
import Modal from '../components/Modal'
import { useToast } from '../components/toast-context'

gsap.registerPlugin(useGSAP)

const MAP_COLORS = [
  { bg: '#D4E4D0', pins: ['var(--coral)', 'var(--forest)', 'var(--sky)'], route: 'var(--forest)' },
  { bg: '#C8DEC5', pins: ['var(--sky)', 'var(--forest)', 'var(--coral)'], route: 'var(--sky)' },
  { bg: '#D9E0C8', pins: ['var(--coral)', 'var(--forest)', 'var(--sky)', 'var(--coral)'], route: 'var(--coral)' },
]

function MiniMap({ index }: { index: number }) {
  const c = MAP_COLORS[index % MAP_COLORS.length]
  const positions = [
    [
      { top: 22, left: 55 },
      { top: 45, left: 150 },
      { top: 28, left: 240 },
    ],
    [
      { top: 18, left: 75 },
      { top: 48, left: 175 },
      { top: 32, left: 265 },
    ],
    [
      { top: 28, left: 45 },
      { top: 18, left: 125 },
      { top: 48, left: 195 },
      { top: 22, left: 275 },
    ],
  ][index % 3]
  const paths = [
    'M59 26Q110 48 154 49Q200 42 244 32',
    'M79 22Q130 46 179 52Q230 38 269 36',
    'M49 32Q90 22 129 22Q170 48 199 52Q240 30 279 26',
  ][index % 3]

  return (
    <div
      style={{
        height: 88,
        background: c.bg,
        position: 'relative',
        overflow: 'hidden',
        borderRadius: '16px 16px 0 0',
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'linear-gradient(rgba(26,92,76,0.05) 1px,transparent 1px),linear-gradient(90deg,rgba(26,92,76,0.05) 1px,transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: '45%',
          left: '-5%',
          right: '-5%',
          height: 2,
          background: 'rgba(255,255,255,0.7)',
          transform: `rotate(${-6 + index * 4}deg)`,
        }}
      />
      <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} viewBox="0 0 340 88">
        <path d={paths} stroke={c.route} strokeWidth="2" fill="none" strokeDasharray="5,4" opacity="0.5" />
      </svg>
      {positions.map((pos, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            top: pos.top,
            left: pos.left,
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: c.pins[i % c.pins.length],
            boxShadow: '0 1px 4px rgba(0,0,0,0.2)',
          }}
        />
      ))}
    </div>
  )
}

export default function PlansPage() {
  const [plans, setPlans] = useState<TripPlan[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [createTitle, setCreateTitle] = useState('')
  const [createCity, setCreateCity] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<TripPlan | null>(null)
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const { showToast } = useToast()

  const cardsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    plansApi
      .list()
      .then(({ data }) => {
        setPlans(data.data)
        setLoading(false)
      })
      .catch(() => {
        setLoading(false)
        showToast('规划列表加载失败', 'error')
      })
  }, [showToast])

  useGSAP(
    () => {
      if (!loading && cardsRef.current && plans.length > 0) {
        gsap.from(cardsRef.current.children, { y: 24, autoAlpha: 0, stagger: 0.06, duration: 0.35, ease: 'power2.out' })
      }
    },
    { dependencies: [loading], scope: cardsRef },
  )

  const handleCreate = async () => {
    const title = createTitle.trim()
    const city = createCity.trim()
    if (title && city) {
      try {
        const { data } = await plansApi.create({ title, destination_city: city })
        setPlans(prev => [data.data, ...prev])
        setCreateTitle('')
        setCreateCity('')
        setShowCreateModal(false)
        showToast('规划已创建', 'success')
      } catch {
        showToast('创建规划失败', 'error')
      }
    }
  }

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const plan = plans.find(p => p.id === id)
    if (plan) setDeleteTarget(plan)
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    try {
      await plansApi.delete(deleteTarget.id)
      setPlans(prev => prev.filter(p => p.id !== deleteTarget.id))
      setDeleteTarget(null)
      showToast('规划已删除', 'success')
    } catch {
      showToast('删除规划失败', 'error')
    }
  }

  const initial = (user?.display_name || '用')[0]

  const getDays = (p: TripPlan) => {
    if (p.start_date && p.end_date) {
      return Math.max(1, Math.ceil((new Date(p.end_date).getTime() - new Date(p.start_date).getTime()) / 86400000) + 1)
    }
    return null
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--paper)' }}>
      {/* Header */}
      <div style={{ background: 'var(--cream)', padding: '40px 24px 24px' }}>
        <div style={{ maxWidth: 600, margin: '0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
            <div>
              <p style={{ fontSize: 14, color: 'var(--pencil)', margin: '0 0 4px' }}>下午好 👋</p>
              <h1
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 28,
                  fontWeight: 700,
                  color: 'var(--ink)',
                  margin: 0,
                }}
              >
                我的规划
              </h1>
            </div>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: '50%',
                background: 'var(--forest)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 16,
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              {initial}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 20 }}>
            <span style={{ fontSize: 14, color: 'var(--pencil)' }}>
              <strong style={{ fontSize: 22, fontWeight: 700, color: 'var(--ink)' }}>{plans.length}</strong> 个规划
            </span>
          </div>
        </div>
      </div>

      {/* Plans */}
      <div style={{ maxWidth: 600, margin: '0 auto', padding: '20px 24px 100px' }}>
        {loading ? (
          <p style={{ textAlign: 'center', color: 'var(--smoke)', marginTop: 40 }}>加载中...</p>
        ) : plans.length === 0 ? (
          <div style={{ textAlign: 'center', marginTop: 60 }}>
            <p style={{ fontSize: 40, marginBottom: 12 }}>🗺️</p>
            <p style={{ color: 'var(--smoke)' }}>还没有规划，点击右下角创建第一个</p>
          </div>
        ) : (
          <div ref={cardsRef}>
            {plans.map((p, idx) => {
              const days = getDays(p)
              const badgeClass =
                p.visibility === 'public' ? 'badge-public' : p.visibility === 'shared' ? 'badge-ai' : 'badge-active'
              const badgeText = p.visibility === 'public' ? '已公开' : p.visibility === 'shared' ? '已共享' : '编辑中'
              return (
                <div
                  key={p.id}
                  onClick={() => navigate(`/plans/${p.id}/edit`)}
                  style={{
                    background: 'var(--cream)',
                    border: '1px solid var(--border)',
                    borderRadius: 16,
                    overflow: 'hidden',
                    marginBottom: 14,
                    cursor: 'pointer',
                    transition: 'box-shadow 0.2s',
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.boxShadow = '0 4px 16px var(--shadow)'
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.boxShadow = 'none'
                  }}
                >
                  <MiniMap index={idx} />
                  <div style={{ padding: '14px 16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink)', marginBottom: 3 }}>
                          {p.title}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--pencil)' }}>
                          {p.destination_city} · {p.start_date || '日期待定'}
                          {p.end_date && ` - ${p.end_date}`}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                        <span className={`badge ${badgeClass}`}>{badgeText}</span>
                        <button
                          aria-label={`删除规划 ${p.title}`}
                          onClick={e => handleDelete(p.id, e)}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--smoke)',
                            cursor: 'pointer',
                            fontSize: 16,
                            lineHeight: 1,
                            minWidth: 44,
                            minHeight: 44,
                          }}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 14, marginTop: 10 }}>
                      <span
                        style={{ fontSize: 11, color: 'var(--pencil)', display: 'flex', alignItems: 'center', gap: 3 }}
                      >
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 12 12"
                          fill="none"
                          stroke="var(--smoke)"
                          strokeWidth="1.5"
                        >
                          <circle cx="6" cy="5" r="2.5" />
                          <path d="M6 1C4 1 2 2.5 2 4.5 2 7 6 11 6 11s4-4 4-6.5C10 2.5 8 1 6 1z" />
                        </svg>
                        标点
                      </span>
                      {days && (
                        <span
                          style={{
                            fontSize: 11,
                            color: 'var(--pencil)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 3,
                          }}
                        >
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 12 12"
                            fill="none"
                            stroke="var(--smoke)"
                            strokeWidth="1.5"
                          >
                            <rect x="1.5" y="2.5" width="9" height="7" rx="1.5" />
                            <path d="M1.5 4.5h9" />
                          </svg>
                          {days} 天
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* FAB */}
      <button
        aria-label="创建规划"
        onClick={() => setShowCreateModal(true)}
        style={{
          position: 'fixed',
          bottom: 88,
          right: 24,
          width: 52,
          height: 52,
          borderRadius: 16,
          background: 'var(--coral)',
          color: '#fff',
          border: 'none',
          fontSize: 24,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 6px 20px rgba(232,111,90,0.35)',
        }}
      >
        +
      </button>

      {showCreateModal && (
        <Modal
          title="创建规划"
          confirmText="创建"
          confirmDisabled={!createTitle.trim() || !createCity.trim()}
          onConfirm={handleCreate}
          onCancel={() => setShowCreateModal(false)}
        >
          <div style={{ display: 'grid', gap: 12 }}>
            <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
              规划标题
              <input
                className="input-field"
                value={createTitle}
                onChange={e => setCreateTitle(e.target.value)}
                placeholder="例如：上海周末散步"
                autoFocus
              />
            </label>
            <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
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
      )}

      {deleteTarget && (
        <Modal
          title="删除规划"
          confirmText="删除"
          destructive
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        >
          <p style={{ color: 'var(--pencil)', fontSize: 14, lineHeight: 1.7 }}>删除后无法恢复：{deleteTarget.title}</p>
        </Modal>
      )}

      <TabBar />
    </div>
  )
}
