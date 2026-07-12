import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { publicApi, type Comment } from '../api/public'
import type { TripPlan } from '../types/api'
import { formatPlanCities } from '../utils/plan-cities'
import { useAuthStore } from '../stores/auth-store'
import { useToast } from '../components/toast-context'

export default function ExploreDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const token = useAuthStore(s => s.token)
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [newComment, setNewComment] = useState('')
  const [myRating, setMyRating] = useState(0)
  const [ratingMsg, setRatingMsg] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const { showToast } = useToast()

  useEffect(() => {
    if (!id) return
    publicApi
      .getPlan(id)
      .then(({ data }) => setPlan(data.data))
      .catch(() => {
        showToast('公开规划加载失败', 'error')
        navigate('/explore')
      })
    publicApi
      .listComments(id)
      .then(({ data }) => setComments(data.data))
      .catch(() => {
        showToast('评论加载失败', 'error')
      })
  }, [id, navigate, showToast])

  const handleRate = async (score: number) => {
    if (!id || !token) {
      setRatingMsg('请先登录')
      return
    }
    const prev = myRating
    setMyRating(score)
    setRatingMsg('')
    try {
      await publicApi.ratePlan(id, score)
      setRatingMsg(`已评 ${score} 分`)
      setTimeout(() => setRatingMsg(''), 2000)
    } catch (err: any) {
      setMyRating(prev)
      setRatingMsg(err.response?.data?.error?.message || '评分失败')
    }
  }

  const handleComment = async () => {
    if (!id || !newComment.trim() || !token) return
    setSubmitting(true)
    try {
      const { data } = await publicApi.addComment(id, newComment)
      setComments(prev => [...prev, data.data])
      setNewComment('')
    } catch {
      showToast('评论发送失败', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteComment = async (commentId: string) => {
    if (!id) return
    try {
      await publicApi.deleteComment(id, commentId)
      setComments(prev => prev.filter(c => c.id !== commentId))
    } catch {
      showToast('删除评论失败', 'error')
    }
  }

  if (!plan) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-faint)' }}>加载中...</div>

  return (
    <div style={{ maxWidth: 600, margin: '0 auto', padding: '40px 20px' }}>
      {/* Back button */}
      <button
        aria-label="返回发现页"
        onClick={() => navigate('/explore')}
        style={{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: 'var(--primary)',
          fontSize: 14,
          fontWeight: 500,
          marginBottom: 20,
          minHeight: 44,
          padding: '0 4px',
          fontFamily: 'var(--font-body)',
        }}
      >
        ← 返回发现
      </button>

      {/* Plan info */}
      <h1
        style={{
          fontSize: 24,
          fontWeight: 700,
          color: 'var(--text)',
          marginBottom: 8,
          fontFamily: 'var(--font-display)',
        }}
      >
        {plan.title}
      </h1>
      <p style={{ color: 'var(--text-muted)', fontSize: 14, marginBottom: 4 }}>
        {[formatPlanCities(plan.cities), plan.start_date || '日期待定'].filter(Boolean).join(' · ')}
        {plan.end_date ? ` - ${plan.end_date}` : ''}
      </p>
      {plan.description && (
        <p style={{ color: 'var(--text-muted)', fontSize: 14, marginBottom: 24, lineHeight: 1.6 }}>{plan.description}</p>
      )}

      {/* Rating section */}
      <div style={{ marginBottom: 32 }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)', marginBottom: 12 }}>评分</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          {[1, 2, 3, 4, 5].map(s => (
            <button
              key={s}
              aria-label={`评分 ${s} 分`}
              onClick={() => handleRate(s)}
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                border: 'none',
                cursor: 'pointer',
                fontSize: 18,
                background: s <= myRating ? 'var(--accent)' : 'var(--bg)',
                color: s <= myRating ? '#fff' : 'var(--text-faint)',
                transition: 'background 0.2s, color 0.2s',
              }}
            >
              ★
            </button>
          ))}
        </div>
        {!token && <p style={{ fontSize: 12, color: 'var(--text-faint)', marginTop: 8 }}>登录后可评分</p>}
        {ratingMsg && (
          <p
            style={{ fontSize: 12, color: ratingMsg.includes('已评') ? 'var(--primary)' : 'var(--accent)', marginTop: 8 }}
          >
            {ratingMsg}
          </p>
        )}
      </div>

      {/* Comments section */}
      <div>
        <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)', marginBottom: 16 }}>
          评论 ({comments.length})
        </h3>

        {token && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
            <input
              value={newComment}
              onChange={e => setNewComment(e.target.value)}
              placeholder="写点什么..."
              aria-label="评论内容"
              onKeyDown={e => e.key === 'Enter' && handleComment()}
              className="input-field"
              style={{
                flex: 1,
                height: 42,
                borderRadius: 21,
                paddingLeft: 16,
                paddingRight: 16,
                fontSize: 14,
              }}
            />
            <button
              aria-label="发送评论"
              onClick={handleComment}
              disabled={submitting || !newComment.trim()}
              style={{
                minHeight: 44,
                padding: '0 20px',
                background: 'var(--primary)',
                color: '#fff',
                border: 'none',
                borderRadius: 10,
                fontWeight: 600,
                cursor: 'pointer',
                fontSize: 14,
                opacity: submitting || !newComment.trim() ? 0.5 : 1,
                fontFamily: 'var(--font-body)',
              }}
            >
              发送
            </button>
          </div>
        )}

        {comments.length === 0 ? (
          <p style={{ textAlign: 'center', color: 'var(--text-faint)', padding: 20, fontSize: 14 }}>暂无评论</p>
        ) : (
          comments.map(c => (
            <div
              key={c.id}
              style={{ display: 'flex', gap: 12, padding: '14px 0', borderBottom: '1px solid var(--border)' }}
            >
              {/* Avatar initial */}
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  background: 'var(--info)',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 14,
                  fontWeight: 600,
                  flexShrink: 0,
                }}
              >
                {(c.user_display_name || '用')[0]}
              </div>
              <div style={{ flex: 1 }}>
                <div
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}
                >
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
                    {c.user_display_name || '用户'}
                  </span>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>
                      {new Date(c.created_at).toLocaleDateString()}
                    </span>
                    {token && (
                      <button
                        aria-label="删除评论"
                        onClick={() => handleDeleteComment(c.id)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--text-faint)',
                          cursor: 'pointer',
                          fontSize: 16,
                          lineHeight: 1,
                          minWidth: 44,
                          minHeight: 44,
                          padding: 0,
                        }}
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>
                <p style={{ fontSize: 14, color: 'var(--text)', margin: 0, lineHeight: 1.5 }}>{c.content}</p>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
