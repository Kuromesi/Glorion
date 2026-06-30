import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { plansApi } from '../api/plans'
import type { TripPlan } from '../types/api'
import { useAuthStore } from '../stores/auth-store'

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

  return (
    <div style={{ maxWidth: 600, margin: '40px auto', padding: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div>
          <p style={{ color: '#666', margin: 0 }}>你好, {user?.display_name || '用户'}</p>
          <h1 style={{ margin: 0 }}>我的规划</h1>
        </div>
        <div>
          <button onClick={() => navigate('/explore')} style={{ marginRight: 8, padding: '8px 16px', background: '#f6f3ee', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13 }}>
            🧭 发现
          </button>
          <button onClick={handleCreate} style={{ marginRight: 8, padding: '8px 16px', background: '#1A5C4C', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer' }}>
            + 新建
          </button>
          <button onClick={() => { logout(); navigate('/login') }} style={{ padding: '8px 16px', background: '#eee', border: 'none', borderRadius: 8, cursor: 'pointer' }}>
            退出
          </button>
        </div>
      </div>
      {loading ? (
        <p style={{ textAlign: 'center', color: '#999' }}>加载中...</p>
      ) : plans.length === 0 ? (
        <p style={{ textAlign: 'center', color: '#999', marginTop: 60 }}>还没有规划，点击上方创建第一个</p>
      ) : (
        plans.map((p) => (
          <div
            key={p.id}
            onClick={() => navigate(`/plans/${p.id}/edit`)}
            style={{ border: '1px solid #e8e4dc', borderRadius: 12, padding: 16, marginBottom: 12, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <div>
              <h3 style={{ margin: '0 0 4px' }}>{p.title}</h3>
              <p style={{ color: '#666', margin: 0, fontSize: 14 }}>
                {p.destination_city} · {p.start_date || '日期待定'}
              </p>
            </div>
            <button onClick={(e) => handleDelete(p.id, e)} style={{ background: 'none', border: 'none', color: '#999', cursor: 'pointer', fontSize: 18 }}>×</button>
          </div>
        ))
      )}
    </div>
  )
}
