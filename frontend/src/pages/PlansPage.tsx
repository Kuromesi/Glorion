import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { plansApi } from '../api/plans'
import type { TripPlan } from '../types/api'
import { useAuthStore } from '../stores/auth-store'
import TabBar from '../components/TabBar'

const BORDER_COLORS = ['var(--coral)', 'var(--sky)', 'var(--forest)']

export default function PlansPage() {
  const [plans, setPlans] = useState<TripPlan[]>([])
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()
  const { user, logout } = useAuthStore()

  useEffect(() => {
    plansApi.list().then(({ data }) => {
      setPlans(data.data)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [])

  const handleCreate = async () => {
    const title = prompt('规划标题')
    const city = prompt('目的地城市')
    if (title && city) {
      const { data } = await plansApi.create({ title, destination_city: city })
      setPlans((prev) => [data.data, ...prev])
    }
  }

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (confirm('确定删除这个规划吗？')) {
      await plansApi.delete(id)
      setPlans((prev) => prev.filter((p) => p.id !== id))
    }
  }

  const initial = (user?.display_name || '用')[0]

  return (
    <div style={{ minHeight: '100vh', background: 'var(--paper)' }}>
      {/* Header Section */}
      <div style={{ background: 'var(--cream)', padding: '40px 24px 24px' }}>
        <div style={{ maxWidth: 600, margin: '0 auto' }}>
          {/* Top row: greeting + avatar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
            <div>
              <p style={{ fontSize: 14, color: 'var(--pencil)', margin: '0 0 4px' }}>下午好</p>
              <h1 style={{
                fontFamily: 'var(--font-display)',
                fontSize: 28,
                fontWeight: 700,
                color: 'var(--ink)',
                margin: 0,
              }}>我的规划</h1>
            </div>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              background: 'var(--forest)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 16,
              fontWeight: 600,
              flexShrink: 0,
            }}>
              {initial}
            </div>
          </div>

          {/* Stats row */}
          <div style={{ display: 'flex', gap: 24, marginTop: 8 }}>
            <span style={{ fontSize: 14, color: 'var(--pencil)' }}>
              <strong style={{ color: 'var(--ink)', fontWeight: 600 }}>{plans.length}</strong> 个规划
            </span>
            <span style={{ fontSize: 14, color: 'var(--pencil)' }}>
              <strong style={{ color: 'var(--ink)', fontWeight: 600 }}>{plans.length}</strong> 个标点
            </span>
          </div>
        </div>
      </div>

      {/* Plans List */}
      <div style={{ maxWidth: 600, margin: '0 auto', padding: '24px 24px 100px' }}>
        {/* Navigation buttons row */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
          <button
            onClick={() => navigate('/explore')}
            style={{
              padding: '8px 16px',
              background: 'var(--cream)',
              border: '1.5px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              cursor: 'pointer',
              fontSize: 13,
              color: 'var(--ink)',
            }}
          >
            🧭 发现
          </button>
          <button
            onClick={() => { logout(); navigate('/login') }}
            style={{
              padding: '8px 16px',
              background: 'var(--paper)',
              border: '1.5px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              cursor: 'pointer',
              fontSize: 13,
              color: 'var(--pencil)',
            }}
          >
            退出
          </button>
        </div>

        {/* Section title */}
        <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink)', marginBottom: 16 }}>进行中</h2>

        {loading ? (
          <p style={{ textAlign: 'center', color: 'var(--smoke)', marginTop: 40 }}>加载中...</p>
        ) : plans.length === 0 ? (
          <p style={{ textAlign: 'center', color: 'var(--smoke)', marginTop: 60 }}>还没有规划，点击右下角按钮创建第一个</p>
        ) : (
          plans.map((p, idx) => (
            <div
              key={p.id}
              className="card"
              onClick={() => navigate(`/plans/${p.id}/edit`)}
              style={{
                position: 'relative',
                overflow: 'hidden',
                padding: '16px 16px 16px 20px',
                marginBottom: 12,
                cursor: 'pointer',
                borderLeft: `4px solid ${BORDER_COLORS[idx % BORDER_COLORS.length]}`,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--ink)' }}>{p.title}</h3>
                    <span className="badge badge-active">编辑中</span>
                  </div>
                  <p style={{ color: 'var(--pencil)', margin: 0, fontSize: 13 }}>
                    {p.destination_city} · {p.start_date || '日期待定'}
                  </p>
                </div>
                <button
                  onClick={(e) => handleDelete(p.id, e)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--smoke)',
                    cursor: 'pointer',
                    fontSize: 18,
                    lineHeight: 1,
                    padding: '0 0 0 8px',
                  }}
                >×</button>
              </div>
              <div style={{ display: 'flex', gap: 16, marginTop: 12 }}>
                <span style={{ fontSize: 12, color: 'var(--pencil)' }}>📍 标点</span>
                <span style={{ fontSize: 12, color: 'var(--pencil)' }}>📅 天数</span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* FAB */}
      <button
        onClick={handleCreate}
        style={{
          position: 'fixed',
          bottom: 90,
          right: 32,
          width: 56,
          height: 56,
          borderRadius: 16,
          background: 'var(--coral)',
          color: '#fff',
          border: 'none',
          fontSize: 24,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 4px 16px rgba(232,111,90,0.4)',
          transition: 'transform 0.2s, box-shadow 0.2s',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.transform = 'scale(1.05)'
          e.currentTarget.style.boxShadow = '0 6px 20px rgba(232,111,90,0.5)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = 'scale(1)'
          e.currentTarget.style.boxShadow = '0 4px 16px rgba(232,111,90,0.4)'
        }}
      >
        +
      </button>

      <TabBar />
    </div>
  )
}
