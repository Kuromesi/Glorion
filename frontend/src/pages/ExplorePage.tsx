import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { publicApi } from '../api/public'
import type { TripPlan } from '../types/api'

const CITIES = ['全部', '上海', '杭州', '成都', '北京', '广州']

const GRADIENT_MAP: Record<string, string> = {
  '上海': 'linear-gradient(135deg, #1A5C4C, #4A7A6C)',
  '杭州': 'linear-gradient(135deg, #2A7A66, #5BA4B5)',
  '成都': 'linear-gradient(135deg, #E86F5A, #F0C27F)',
}
const DEFAULT_GRADIENT = 'linear-gradient(135deg, #5BA4B5, #8DC4D1)'

function getGradient(city: string) {
  return GRADIENT_MAP[city] || DEFAULT_GRADIENT
}

export default function ExplorePage() {
  const [plans, setPlans] = useState<TripPlan[]>([])
  const [city, setCity] = useState('')
  const [search, setSearch] = useState('')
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
    <div style={{ maxWidth: 600, margin: '0 auto', paddingBottom: 90 }}>
      {/* Header */}
      <div style={{ background: 'var(--cream)', padding: '40px 24px 16px' }}>
        <h1 style={{
          fontFamily: 'var(--font-display)',
          fontSize: 28,
          fontWeight: 700,
          color: 'var(--ink)',
          marginBottom: 16,
        }}>发现好规划</h1>

        {/* Search bar */}
        <div style={{ position: 'relative' }}>
          <svg
            style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: 'var(--smoke)' }}
            width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2"
          >
            <circle cx="8" cy="8" r="5" />
            <line x1="12" y1="12" x2="16" y2="16" />
          </svg>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索目的地、关键词"
            style={{
              width: '100%',
              height: 48,
              background: 'var(--paper)',
              border: '1.5px solid var(--border)',
              borderRadius: 14,
              paddingLeft: 44,
              paddingRight: 16,
              fontSize: 14,
              color: 'var(--ink)',
              outline: 'none',
              fontFamily: 'var(--font-body)',
            }}
          />
        </div>
      </div>

      {/* Filter chips */}
      <div style={{
        display: 'flex',
        gap: 8,
        padding: '16px 24px',
        overflowX: 'auto',
      }}>
        {CITIES.map((c) => {
          const isActive = (c === '全部' && !city) || c === city
          return (
            <button
              key={c}
              onClick={() => setCity(c === '全部' ? '' : c)}
              className={`chip${isActive ? ' active' : ''}`}
            >
              {c}
            </button>
          )
        })}
      </div>

      {/* Plan list */}
      <div style={{ padding: '0 24px' }}>
        {loading ? (
          <p style={{ textAlign: 'center', color: 'var(--smoke)', padding: 40 }}>加载中...</p>
        ) : plans.length === 0 ? (
          <p style={{ textAlign: 'center', color: 'var(--smoke)', padding: 40 }}>暂无公开规划</p>
        ) : (
          plans.map((p) => (
            <div
              key={p.id}
              onClick={() => navigate(`/explore/${p.id}`)}
              className="card"
              style={{ marginBottom: 14, cursor: 'pointer', overflow: 'hidden' }}
            >
              {/* Cover */}
              <div style={{
                height: 140,
                background: getGradient(p.destination_city),
                position: 'relative',
                padding: 16,
                display: 'flex',
                alignItems: 'flex-end',
              }}>
                {/* Route SVG decoration */}
                <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.5 }} viewBox="0 0 360 140">
                  <path d="M30 100Q80 40 140 70Q200 100 260 50Q320 20 340 60" stroke="rgba(255,255,255,.3)" strokeWidth="2" fill="none" strokeDasharray="6,4" />
                  <circle cx="30" cy="100" r="4" fill="rgba(255,255,255,.5)" />
                  <circle cx="140" cy="70" r="4" fill="rgba(255,255,255,.5)" />
                  <circle cx="260" cy="50" r="4" fill="rgba(255,255,255,.5)" />
                </svg>
                {/* Tag */}
                <span style={{
                  position: 'relative',
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#fff',
                  background: 'rgba(0,0,0,0.3)',
                  padding: '4px 10px',
                  borderRadius: 6,
                  backdropFilter: 'blur(4px)',
                }}>
                  {p.start_date && p.end_date
                    ? `${Math.max(1, Math.ceil((new Date(p.end_date).getTime() - new Date(p.start_date).getTime()) / 86400000)) + 1} 天 · ${p.destination_city}`
                    : `${p.destination_city}`}
                </span>
              </div>

              {/* Body */}
              <div style={{ padding: '14px 16px 16px' }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink)', marginBottom: 4 }}>
                  {p.title}
                </div>
                <div style={{ fontSize: 13, color: 'var(--pencil)', marginBottom: 12 }}>
                  {p.start_date || '日期待定'}
                  {p.end_date && ` - ${p.end_date}`}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, color: 'var(--pencil)' }}>
                    {p.destination_city}
                    {p.start_date && p.end_date && ` · ${Math.max(1, Math.ceil((new Date(p.end_date).getTime() - new Date(p.start_date).getTime()) / 86400000)) + 1} 天`}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--coral)', display: 'flex', alignItems: 'center', gap: 3 }}>
                    ★ —
                  </span>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Bottom tab bar */}
      <div style={{
        position: 'fixed', bottom: 0, left: 0, right: 0, height: 70,
        background: 'var(--cream)', borderTop: '1px solid var(--border)',
        display: 'flex', alignItems: 'center', zIndex: 100,
      }}>
        <button
          onClick={() => navigate('/plans')}
          style={{
            flex: 1, background: 'none', border: 'none', cursor: 'pointer',
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
            color: 'var(--smoke)', fontSize: 11,
          }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <line x1="3" y1="9" x2="21" y2="9" />
            <line x1="9" y1="9" x2="9" y2="21" />
          </svg>
          <span>规划</span>
        </button>
        <button
          style={{
            flex: 1, background: 'none', border: 'none', cursor: 'pointer',
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
            color: 'var(--forest)', fontSize: 11, fontWeight: 700,
          }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
          </svg>
          <span>发现</span>
        </button>
        <button
          onClick={() => navigate('/plans')}
          style={{
            flex: 1, background: 'none', border: 'none', cursor: 'pointer',
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
            color: 'var(--smoke)', fontSize: 11,
          }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
          <span>我的</span>
        </button>
      </div>
    </div>
  )
}
