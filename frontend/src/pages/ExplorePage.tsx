import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { publicApi } from '../api/public'
import type { TripPlan } from '../types/api'

const CITIES = ['全部', '上海', '杭州', '成都', '北京', '广州']

export default function ExplorePage() {
  const [plans, setPlans] = useState<TripPlan[]>([])
  const [city, setCity] = useState('')
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()

  useEffect(() => {
    setLoading(true)
    publicApi.listPlans({ city: city || undefined })
      .then(({ data }) => setPlans(data.data))
      .catch(() => setPlans([]))
      .finally(() => setLoading(false))
  }, [city])

  return (
    <div style={{ maxWidth: 600, margin: '0 auto', padding: '40px 20px 80px' }}>
      <h1 style={{ fontSize: 28, fontWeight: 700, marginBottom: 16 }}>发现好规划</h1>

      {/* Filter chips */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 24, overflowX: 'auto' }}>
        {CITIES.map((c) => {
          const isActive = (c === '全部' && !city) || c === city
          return (
            <button
              key={c}
              onClick={() => setCity(c === '全部' ? '' : c)}
              style={{
                padding: '8px 16px', borderRadius: 20, fontSize: 13, fontWeight: 500,
                whiteSpace: 'nowrap', cursor: 'pointer',
                border: 'none',
                background: isActive ? '#1A5C4C' : '#f6f3ee',
                color: isActive ? '#fff' : '#6b6860',
              }}
            >
              {c}
            </button>
          )
        })}
      </div>

      {/* Plan list */}
      {loading ? (
        <p style={{ textAlign: 'center', color: '#999', padding: 40 }}>加载中...</p>
      ) : plans.length === 0 ? (
        <p style={{ textAlign: 'center', color: '#999', padding: 40 }}>暂无公开规划</p>
      ) : (
        plans.map((p) => (
          <div
            key={p.id}
            onClick={() => navigate(`/explore/${p.id}`)}
            style={{
              background: '#fffcf5', border: '1px solid #e8e4dc', borderRadius: 16,
              padding: 18, marginBottom: 14, cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>{p.title}</div>
            <div style={{ fontSize: 13, color: '#6b6860', marginBottom: 8 }}>
              {p.destination_city} · {p.start_date || '日期待定'}
              {p.end_date && ` - ${p.end_date}`}
            </div>
            <div style={{ fontSize: 12, color: '#1A5C4C' }}>
              {p.visibility === 'public' ? '公开' : ''}
            </div>
          </div>
        ))
      )}

      {/* Bottom tab bar */}
      <div style={{
        position: 'fixed', bottom: 0, left: 0, right: 0, height: 70,
        background: '#fffcf5', borderTop: '1px solid #e8e4dc',
        display: 'flex', padding: '8px 0 16px',
      }}>
        <button onClick={() => navigate('/plans')} style={{ flex: 1, background: 'none', border: 'none', cursor: 'pointer', color: '#c4bfb4', fontSize: 12 }}>
          📋 规划
        </button>
        <button style={{ flex: 1, background: 'none', border: 'none', cursor: 'pointer', color: '#1A5C4C', fontSize: 12, fontWeight: 700 }}>
          🧭 发现
        </button>
        <button onClick={() => navigate('/plans')} style={{ flex: 1, background: 'none', border: 'none', cursor: 'pointer', color: '#c4bfb4', fontSize: 12 }}>
          👤 我的
        </button>
      </div>
    </div>
  )
}
