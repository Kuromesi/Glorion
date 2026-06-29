import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { plansApi } from '../api/plans'
import type { TripPlan } from '../types/api'

export default function PlanEditPage() {
  const { id } = useParams<{ id: string }>()
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (id) plansApi.get(id).then(({ data }) => setPlan(data.data))
  }, [id])

  if (!plan) return <div style={{ padding: 40, textAlign: 'center' }}>加载中...</div>

  return (
    <div style={{ maxWidth: 600, margin: '40px auto', padding: 20 }}>
      <button onClick={() => navigate('/plans')} style={{ background: 'none', border: 'none', cursor: 'pointer', marginBottom: 16, color: '#1A5C4C' }}>
        ← 返回列表
      </button>
      <h1>{plan.title}</h1>
      <p style={{ color: '#666' }}>{plan.destination_city}</p>
      <div style={{ marginTop: 40, padding: 40, background: '#f6f3ee', borderRadius: 16, textAlign: 'center' }}>
        <p style={{ color: '#999', fontSize: 18 }}>🗺️</p>
        <p style={{ color: '#999' }}>地图编辑器将在 Phase 2 实现</p>
        <p style={{ color: '#bbb', fontSize: 13 }}>这里将展示高德地图、标点和路线</p>
      </div>
    </div>
  )
}
