import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { publicApi, type Comment } from '../api/public'
import type { TripPlan } from '../types/api'
import { useAuthStore } from '../stores/auth-store'

export default function ExploreDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const token = useAuthStore((s) => s.token)
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [newComment, setNewComment] = useState('')
  const [myRating, setMyRating] = useState(0)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!id) return
    publicApi.getPlan(id).then(({ data }) => setPlan(data.data)).catch(() => navigate('/explore'))
    publicApi.listComments(id).then(({ data }) => setComments(data.data)).catch(() => {})
  }, [id])

  const handleRate = async (score: number) => {
    if (!id || !token) return
    setMyRating(score)
    try {
      await publicApi.ratePlan(id, score)
    } catch {}
  }

  const handleComment = async () => {
    if (!id || !newComment.trim() || !token) return
    setSubmitting(true)
    try {
      const { data } = await publicApi.addComment(id, newComment)
      setComments((prev) => [...prev, data.data])
      setNewComment('')
    } catch {}
    setSubmitting(false)
  }

  const handleDeleteComment = async (commentId: string) => {
    if (!id) return
    await publicApi.deleteComment(id, commentId)
    setComments((prev) => prev.filter((c) => c.id !== commentId))
  }

  if (!plan) return <div style={{ padding: 40, textAlign: 'center' }}>加载中...</div>

  return (
    <div style={{ maxWidth: 600, margin: '0 auto', padding: '40px 20px' }}>
      <button onClick={() => navigate('/explore')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#1A5C4C', marginBottom: 16 }}>
        ← 返回发现
      </button>

      <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 8 }}>{plan.title}</h1>
      <p style={{ color: '#6b6860', marginBottom: 4 }}>
        {plan.destination_city} · {plan.start_date || '日期待定'}{plan.end_date ? ` - ${plan.end_date}` : ''}
      </p>
      {plan.description && <p style={{ color: '#6b6860', marginBottom: 16 }}>{plan.description}</p>}

      {/* Rating */}
      <div style={{ marginBottom: 24 }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>评分</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          {[1, 2, 3, 4, 5].map((s) => (
            <button
              key={s}
              onClick={() => handleRate(s)}
              style={{
                width: 36, height: 36, borderRadius: '50%', border: 'none', cursor: 'pointer',
                fontSize: 18,
                background: s <= myRating ? '#E86F5A' : '#f6f3ee',
                color: s <= myRating ? '#fff' : '#c4bfb4',
              }}
            >
              ★
            </button>
          ))}
        </div>
        {!token && <p style={{ fontSize: 12, color: '#c4bfb4', marginTop: 4 }}>登录后可评分</p>}
      </div>

      {/* Comments */}
      <div>
        <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>评论 ({comments.length})</h3>

        {token && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <input
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder="写点什么..."
              onKeyDown={(e) => e.key === 'Enter' && handleComment()}
              style={{
                flex: 1, height: 42, border: '1.5px solid #e8e4dc', borderRadius: 10,
                padding: '0 14px', fontSize: 14, outline: 'none',
              }}
            />
            <button
              onClick={handleComment}
              disabled={submitting || !newComment.trim()}
              style={{
                padding: '0 18px', background: '#1A5C4C', color: '#fff',
                border: 'none', borderRadius: 10, fontWeight: 600, cursor: 'pointer',
                opacity: submitting || !newComment.trim() ? 0.5 : 1,
              }}
            >
              发送
            </button>
          </div>
        )}

        {comments.length === 0 ? (
          <p style={{ textAlign: 'center', color: '#c4bfb4', padding: 20 }}>暂无评论</p>
        ) : (
          comments.map((c) => (
            <div key={c.id} style={{ padding: '12px 0', borderBottom: '1px solid #f0ece6' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{c.user_display_name || '用户'}</span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: '#c4bfb4' }}>{new Date(c.created_at).toLocaleDateString()}</span>
                  {token && (
                    <button onClick={() => handleDeleteComment(c.id)} style={{ background: 'none', border: 'none', color: '#c4bfb4', cursor: 'pointer', fontSize: 14 }}>×</button>
                  )}
                </div>
              </div>
              <p style={{ fontSize: 14, color: '#2b2d2e', margin: 0 }}>{c.content}</p>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
