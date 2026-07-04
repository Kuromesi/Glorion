import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { publicApi } from '../api/public'
import type { TripPlan } from '../types/api'
import TabBar from '../components/TabBar'
import { useToast } from '../components/toast-context'

const CITIES = ['全部', '上海', '杭州', '成都', '北京', '广州']

const MAP_COLORS = [
  { bg: '#D4E4D0', pins: ['var(--coral)', 'var(--forest)', 'var(--sky)'], route: 'var(--forest)' },
  { bg: '#C8DEC5', pins: ['var(--sky)', 'var(--forest)', 'var(--coral)'], route: 'var(--sky)' },
  { bg: '#D9E0C8', pins: ['var(--coral)', 'var(--forest)', 'var(--sky)', 'var(--coral)'], route: 'var(--coral)' },
  { bg: '#D0DDE4', pins: ['var(--forest)', 'var(--sky)', 'var(--coral)'], route: 'var(--forest)' },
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
    [
      { top: 35, left: 65 },
      { top: 20, left: 160 },
      { top: 42, left: 250 },
    ],
  ][index % 4]
  const paths = [
    'M59 26Q110 48 154 49Q200 42 244 32',
    'M79 22Q130 46 179 52Q230 38 269 36',
    'M49 32Q90 22 129 22Q170 48 199 52Q240 30 279 26',
    'M69 39Q120 24 164 24Q210 42 254 46',
  ][index % 4]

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
          transform: `rotate(${-6 + index * 3}deg)`,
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

function getDays(p: TripPlan) {
  if (p.start_date && p.end_date) {
    return Math.max(1, Math.ceil((new Date(p.end_date).getTime() - new Date(p.start_date).getTime()) / 86400000) + 1)
  }
  return null
}

export default function ExplorePage() {
  const [plans, setPlans] = useState<TripPlan[]>([])
  const [city, setCity] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()
  const { showToast } = useToast()

  useEffect(() => {
    setLoading(true)
    publicApi
      .listPlans({ city: city || undefined })
      .then(({ data }) => setPlans(data.data))
      .catch(() => {
        setPlans([])
        showToast('公开规划加载失败', 'error')
      })
      .finally(() => setLoading(false))
  }, [city, showToast])

  const keyword = search.trim().toLowerCase()
  const filteredPlans = keyword
    ? plans.filter(p =>
        [p.title, p.destination_city, p.description || ''].some(value => value.toLowerCase().includes(keyword)),
      )
    : plans

  return (
    <div style={{ minHeight: '100vh', background: 'var(--paper)' }}>
      {/* Header */}
      <div style={{ background: 'var(--cream)', padding: '40px 24px 16px' }}>
        <div style={{ maxWidth: 600, margin: '0 auto' }}>
          <h1
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: 28,
              fontWeight: 700,
              color: 'var(--ink)',
              marginBottom: 16,
            }}
          >
            发现好规划
          </h1>

          {/* Search bar */}
          <div style={{ position: 'relative', marginBottom: 16 }}>
            <svg
              style={{
                position: 'absolute',
                left: 16,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--smoke)',
              }}
              width="18"
              height="18"
              viewBox="0 0 18 18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="8" cy="8" r="5" />
              <line x1="12" y1="12" x2="16" y2="16" />
            </svg>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              aria-label="搜索公开规划"
              placeholder="搜索目的地、关键词"
              className="input-field"
              style={{ height: 48, borderRadius: 14, paddingLeft: 44 }}
            />
          </div>

          {/* Filter chips */}
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
            {CITIES.map(c => {
              const isActive = (c === '全部' && !city) || c === city
              return (
                <button
                  key={c}
                  aria-pressed={isActive}
                  onClick={() => setCity(c === '全部' ? '' : c)}
                  className={`chip${isActive ? ' active' : ''}`}
                >
                  {c}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Plan list */}
      <div style={{ maxWidth: 600, margin: '0 auto', padding: '20px 24px 100px' }}>
        {loading ? (
          <p style={{ textAlign: 'center', color: 'var(--smoke)', padding: 40 }}>加载中...</p>
        ) : filteredPlans.length === 0 ? (
          <div style={{ textAlign: 'center', marginTop: 60 }}>
            <p style={{ fontSize: 40, marginBottom: 12 }}>🧭</p>
            <p style={{ color: 'var(--smoke)' }}>{keyword ? '没有匹配的公开规划' : '暂无公开规划'}</p>
          </div>
        ) : (
          filteredPlans.map((p, idx) => {
            const days = getDays(p)
            return (
              <div
                key={p.id}
                onClick={() => navigate(`/explore/${p.id}`)}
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
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink)', marginBottom: 3 }}>{p.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--pencil)', marginBottom: 10 }}>
                    {p.destination_city} · {p.start_date || '日期待定'}
                    {p.end_date && ` - ${p.end_date}`}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', gap: 14 }}>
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
                        {p.destination_city}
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
                    <span
                      style={{
                        fontSize: 13,
                        fontWeight: 700,
                        color: 'var(--coral)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 3,
                      }}
                    >
                      ★
                    </span>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      <TabBar />
    </div>
  )
}
