import { useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { publicApi, type Comment } from '../api/public'
import type { PlanPoint } from '../api/points'
import { usersApi } from '../api/users'
import { useAuthStore } from '../stores/auth-store'
import { useToast } from '../components/toast-context'
import { Skeleton } from '../components/Skeleton'
import { TYPE_META } from '../utils/constants'
import './ExploreDetailPage.css'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Format a date range for display: "11月8日 – 11月12日" or just start. */
function formatDateRange(start: string | null, end: string | null): string {
  if (!start) return '日期待定'
  try {
    const s = new Date(start)
    const sm = `${s.getMonth() + 1}月${s.getDate()}日`
    if (!end || start === end) return sm
    const e = new Date(end)
    // Same month → "11月8日 – 12日"; different → "11月8日 – 12月3日"
    if (s.getMonth() === e.getMonth()) {
      return `${sm} – ${e.getDate()}日`
    }
    return `${sm} – ${e.getMonth() + 1}月${e.getDate()}日`
  } catch {
    return start
  }
}

function initialOf(name: string | undefined | null): string {
  return name?.charAt(0) || '?'
}

function pointTypeClass(pt: string | null): string {
  if (!pt) return ''
  if (pt in TYPE_META) return pt
  return ''
}

function pointIcon(pt: string | null): string {
  if (!pt) return '📍'
  const meta = (TYPE_META as Record<string, { icon: string }>)[pt]
  return meta?.icon ?? '📍'
}

function pointLabel(pt: string | null): string {
  if (!pt) return ''
  const meta = (TYPE_META as Record<string, { label: string }>)[pt]
  return meta?.label ?? ''
}

/** Relative time label like "3 天前", "1 周前". */
function relativeTime(iso: string): string {
  try {
    const diff = Date.now() - new Date(iso).getTime()
    const mins = Math.floor(diff / 60_000)
    if (mins < 1) return '刚刚'
    if (mins < 60) return `${mins} 分钟前`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `${hrs} 小时前`
    const days = Math.floor(hrs / 24)
    if (days < 7) return `${days} 天前`
    const weeks = Math.floor(days / 7)
    if (weeks < 5) return `${weeks} 周前`
    return new Date(iso).toLocaleDateString()
  } catch {
    return ''
  }
}

/** Group points by day_index and sort within each day by sort_order. */
function groupByDay(points: PlanPoint[]): Map<number, PlanPoint[]> {
  const map = new Map<number, PlanPoint[]>()
  for (const p of points) {
    const d = p.day_index
    if (!map.has(d)) map.set(d, [])
    map.get(d)!.push(p)
  }
  for (const [, arr] of map) {
    arr.sort((a, b) => a.sort_order - b.sort_order)
  }
  return map
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ExploreDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const token = useAuthStore(s => s.token)
  const { showToast } = useToast()
  const queryClient = useQueryClient()

  // ---- data fetching ----
  const planQ = useQuery({
    queryKey: ['explore-plan', id],
    queryFn: async () => (await publicApi.getPlan(id!)).data.data,
    enabled: !!id,
    retry: false,
  })

  const pointsQ = useQuery({
    queryKey: ['explore-points', id],
    queryFn: async () => (await publicApi.listPoints(id!)).data.data,
    enabled: !!id,
    staleTime: 30_000,
  })

  const commentsQ = useQuery({
    queryKey: ['explore-comments', id],
    queryFn: async () => (await publicApi.listComments(id!)).data.data,
    enabled: !!id,
    staleTime: 30_000,
  })

  // Owner profile — only fetch once we have the plan
  const ownerId = planQ.data?.owner_id
  const ownerQ = useQuery({
    queryKey: ['user-profile', ownerId],
    queryFn: async () => (await usersApi.getProfile(ownerId!)).data.data,
    enabled: !!ownerId,
    staleTime: 60_000,
  })

  // ---- local state ----
  const [activeDay, setActiveDay] = useState<number>(1)
  const [myRating, setMyRating] = useState(0)
  const [newComment, setNewComment] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // ---- derived ----
  const plan = planQ.data
  const points = pointsQ.data ?? []
  const comments = commentsQ.data ?? []

  const dayMap = useMemo(() => groupByDay(points), [points])
  const dayNumbers = useMemo(() => {
    if (plan?.day_count) {
      return Array.from({ length: plan.day_count }, (_, i) => i + 1)
    }
    // Fallback: derive from actual points
    const keys = Array.from(dayMap.keys()).sort((a, b) => a - b)
    return keys.length > 0 ? keys : [1]
  }, [plan?.day_count, dayMap])

  const currentDayPoints = dayMap.get(activeDay) ?? []
  const totalPoints = points.length

  // ---- error handling ----
  const planError = planQ.error as { response?: { status?: number } } | null
  const status = planError?.response?.status

  if (planQ.isLoading) {
    return (
      <div className="explore-detail">
        {/* skeleton hero */}
        <div style={{ height: 232, background: 'var(--primary-10)' }} />
        <div className="ed-body ed-skeleton" aria-busy="true" aria-label="加载中">
          <Skeleton width="60%" height={14} style={{ marginBottom: 12 }} />
          <Skeleton width="100%" height={20} style={{ marginBottom: 8 }} />
          <Skeleton width="80%" height={12} style={{ marginBottom: 24 }} />
          <Skeleton width="100%" height={120} />
        </div>
      </div>
    )
  }

  if (planQ.isError && (status === 403 || status === 404)) {
    return (
      <div className="explore-detail">
        <div className="ed-error-card" role="status">
          <p>这份规划未公开或你无权查看</p>
          <button type="button" onClick={() => navigate(-1)}>
            返回
          </button>
        </div>
      </div>
    )
  }

  if (planQ.isError || !plan) {
    return (
      <div className="explore-detail">
        <div className="ed-error-card" role="status">
          <p>加载失败，请稍后重试</p>
          <button type="button" onClick={() => navigate(-1)}>
            返回
          </button>
        </div>
      </div>
    )
  }

  // ---- handlers ----
  const handleRate = async (score: number) => {
    if (!token) {
      showToast('请先登录再评分', 'info')
      return
    }
    const prev = myRating
    setMyRating(score)
    try {
      await publicApi.ratePlan(id!, score)
      showToast(`已评 ${score} 分`, 'success')
    } catch {
      setMyRating(prev)
      showToast('评分失败', 'error')
    }
  }

  const handleComment = async () => {
    if (!id || !newComment.trim() || !token) return
    setSubmitting(true)
    try {
      const { data } = await publicApi.addComment(id, newComment)
      // Immutable cache update so React Query detects the change
      queryClient.setQueryData(['explore-comments', id], (prev: Comment[] | undefined) =>
        prev ? [...prev, data.data] : [data.data],
      )
      setNewComment('')
    } catch {
      showToast('评论发送失败', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleCopyStub = () => {
    showToast('即将开放', 'info')
  }

  // ---- render ----
  const citiesLine = plan.cities?.join(' · ') || '城市待定'
  const datesLine = formatDateRange(plan.start_date, plan.end_date)
  const dayCountLabel = plan.day_count ? `${plan.day_count} 天` : ''
  const pointCountLabel = totalPoints > 0 ? `${totalPoints} 个地点` : ''
  const metaParts = [citiesLine, datesLine, [dayCountLabel, pointCountLabel].filter(Boolean).join(' · ')].filter(
    Boolean,
  )

  return (
    <div className="explore-detail">
      {/* ===== HERO ===== */}
      <div className="ed-hero">
        {/* Decorative map SVG */}
        <svg className="map" viewBox="0 0 390 232" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <g stroke="rgba(255,255,255,0.12)" strokeWidth="1" fill="none">
            <path d="M0 40 H390 M0 96 H390 M0 152 H390 M0 208 H390" />
            <path d="M70 0 V232 M170 0 V232 M270 0 V232 M340 0 V232" />
          </g>
          <path
            d="M40 190 C110 120, 150 170, 210 110 S320 70, 350 120"
            fill="none"
            stroke="var(--primary)"
            strokeOpacity="1"
            strokeWidth="3"
            strokeDasharray="3 9"
            strokeLinecap="round"
          />
          <circle cx="40" cy="190" r="7" fill="var(--primary)" />
          <circle cx="210" cy="110" r="6" fill="var(--accent)" stroke="var(--surface-dark)" strokeWidth="2" />
          <circle cx="350" cy="120" r="7" fill="var(--on-dark)" />
        </svg>

        {/* Top bar: back + bookmark stub */}
        <div className="ed-hero__top">
          <button type="button" className="ed-iconbtn" aria-label="返回" onClick={() => navigate(-1)}>
            <svg viewBox="0 0 24 24">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <button type="button" className="ed-iconbtn" aria-label="收藏" onClick={handleCopyStub}>
            <svg viewBox="0 0 24 24">
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
            </svg>
          </button>
        </div>

        {/* Caption: owner pill + title + meta */}
        <div className="ed-hero__caption">
          {ownerQ.data && (
            <span className="ed-owner-pill">
              <span className="av">
                {ownerQ.data.avatar_url ? (
                  <img src={ownerQ.data.avatar_url} alt="" />
                ) : (
                  initialOf(ownerQ.data.display_name)
                )}
              </span>
              {ownerQ.data.display_name} 的规划
            </span>
          )}
          {!ownerQ.data && !ownerQ.isLoading && (
            <span className="ed-owner-pill">
              <span className="av">?</span>
              规划详情
            </span>
          )}
          <h1>{plan.title}</h1>
          <div className="ed-hero__meta">
            {metaParts.map((part, i) => (
              <span key={i}>
                {i > 0 && <span className="dot">·</span>}
                {part}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* ===== BODY ===== */}
      <div className="ed-body">
        {/* Visitor note strip */}
        <div className="ed-visitor-note">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          只读浏览 · 「复制到我的规划」即可自由编辑
        </div>

        {/* Day tabs */}
        <div className="ed-day-tabs" role="tablist" aria-label="天数切换">
          {dayNumbers.map(d => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={d === activeDay}
              className={`ed-day-tab${d === activeDay ? ' active' : ''}`}
              onClick={() => setActiveDay(d)}
            >
              第 {d} 天
            </button>
          ))}
        </div>

        {/* Timeline for active day */}
        {currentDayPoints.length === 0 ? (
          <div className="ed-empty-day">这一天还没有安排地点</div>
        ) : (
          <div className="ed-timeline" role="list" aria-label={`第 ${activeDay} 天行程`}>
            {currentDayPoints.map((pt, idx) => {
              const typeCls = pointTypeClass(pt.point_type)
              const icon = pointIcon(pt.point_type)
              const label = pointLabel(pt.point_type)
              const isLast = idx === currentDayPoints.length - 1

              // Build tags array: type label + stay minutes + custom tags
              const tagItems: string[] = []
              if (label) tagItems.push(label)
              if (pt.stay_minutes) tagItems.push(`停留 ${pt.stay_minutes} 分钟`)
              if (pt.tags) tagItems.push(...pt.tags)

              return (
                <div key={pt.id}>
                  <div className="ed-tl-item" role="listitem">
                    <div className="ed-tl-rail">
                      <div className={`ed-tl-node ${typeCls}`} aria-label={label || '地点'}>
                        {icon}
                      </div>
                      {!isLast && <div className="ed-tl-line" />}
                    </div>
                    <div className="ed-tl-card">
                      <h5>{pt.name}</h5>
                      {pt.address && <div className="addr">{pt.address}</div>}
                      {tagItems.length > 0 && (
                        <div className="tags">
                          {tagItems.map((t, ti) => (
                            <span key={ti}>{t}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  {/* Move row between points (stub — no distance data yet) */}
                  {!isLast && (
                    <div className="ed-tl-move">
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M12 2v20M5 9l7-7 7 7" />
                      </svg>
                      下一站
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* ===== RATING BLOCK ===== */}
        <div className="ed-rate-block">
          <div className="ed-rate-stars" aria-label="评分">
            {[1, 2, 3, 4, 5].map(s => (
              <button
                key={s}
                type="button"
                className={`ed-rate-star${s <= myRating ? ' filled' : ''}`}
                aria-label={`评 ${s} 分`}
                onClick={() => handleRate(s)}
              >
                ★
              </button>
            ))}
          </div>
          <div className="ed-rate-score">{myRating > 0 ? `${myRating}.0` : '–'}</div>
          <div className="ed-rate-hint">{token ? '轻点星星为这份规划打分' : '登录后可评分'}</div>
        </div>

        {/* ===== COMMENTS ===== */}
        <div className="ed-comments-sec">
          <h3>留言</h3>
          <small>{comments.length} 条</small>
        </div>

        {comments.length === 0 ? (
          <div className="ed-empty-day">暂无留言</div>
        ) : (
          comments.map(c => (
            <div key={c.id} className="ed-comment">
              <div className="av">{initialOf(c.user_display_name)}</div>
              <div>
                <div className="who">
                  {c.user_display_name || '用户'}
                  <time>{relativeTime(c.created_at)}</time>
                </div>
                <p>{c.content}</p>
              </div>
            </div>
          ))
        )}

        {/* Comment input bar */}
        {token ? (
          <div className="ed-comment-bar">
            <input
              value={newComment}
              onChange={e => setNewComment(e.target.value)}
              placeholder="说点什么…"
              aria-label="评论内容"
              onKeyDown={e => e.key === 'Enter' && handleComment()}
            />
            <button type="button" aria-label="发送" disabled={submitting || !newComment.trim()} onClick={handleComment}>
              <svg viewBox="0 0 24 24">
                <path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" />
              </svg>
            </button>
          </div>
        ) : (
          <div className="ed-rate-hint" style={{ textAlign: 'center', marginTop: 12 }}>
            登录后可留言
          </div>
        )}
      </div>
    </div>
  )
}
