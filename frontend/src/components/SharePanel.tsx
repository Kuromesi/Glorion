import { useState, useEffect } from 'react'
import { membersApi, type PlanMember } from '../api/members'

interface Props {
  planId: string
  onClose: () => void
}

export default function SharePanel({ planId, onClose }: Props) {
  const [members, setMembers] = useState<PlanMember[]>([])
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    membersApi.list(planId).then(({ data }) => setMembers(data.data)).catch(() => {})
  }, [planId])

  const handleInvite = async () => {
    if (!email.trim()) return
    setError('')
    setLoading(true)
    try {
      const { data } = await membersApi.invite(planId, { email, role: 'editor' })
      setMembers((prev) => [...prev, data.data])
      setEmail('')
    } catch (err: any) {
      setError(err.response?.data?.error?.message || '邀请失败')
    } finally {
      setLoading(false)
    }
  }

  const handleRemove = async (memberId: string) => {
    if (!confirm('确定移除这位搭子吗？')) return
    await membersApi.remove(planId, memberId)
    setMembers((prev) => prev.filter((m) => m.id !== memberId))
  }

  const statusLabel = (s: string) => {
    switch (s) {
      case 'pending': return { text: '待接受', bg: '#FFF3CD', color: '#856404' }
      case 'accepted': return { text: '已加入', bg: 'rgba(26,92,76,0.1)', color: '#1A5C4C' }
      case 'declined': return { text: '已拒绝', bg: '#f0ece6', color: '#6b6860' }
      case 'revoked': return { text: '已撤销', bg: '#f0ece6', color: '#6b6860' }
      default: return { text: s, bg: '#eee', color: '#666' }
    }
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 1000,
      display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
    }}>
      <div style={{
        background: '#fffcf5', borderRadius: '20px 20px 0 0', width: '100%', maxWidth: 500,
        maxHeight: '70vh', display: 'flex', flexDirection: 'column',
      }}>
        {/* Header */}
        <div style={{ padding: '20px 20px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: 18 }}>搭子共享</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: '#6b6860' }}>×</button>
        </div>

        {/* Invite form */}
        <div style={{ padding: '0 20px 16px', display: 'flex', gap: 8 }}>
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="输入搭子的邮箱"
            onKeyDown={(e) => e.key === 'Enter' && handleInvite()}
            style={{
              flex: 1, height: 42, border: '1.5px solid #e8e4dc', borderRadius: 10,
              padding: '0 14px', fontSize: 14, outline: 'none',
            }}
          />
          <button
            onClick={handleInvite}
            disabled={loading}
            style={{
              padding: '0 18px', background: '#1A5C4C', color: '#fff',
              border: 'none', borderRadius: 10, fontWeight: 600, fontSize: 14, cursor: 'pointer',
            }}
          >
            {loading ? '...' : '邀请'}
          </button>
        </div>
        {error && <p style={{ padding: '0 20px', color: '#E86F5A', fontSize: 13, margin: 0 }}>{error}</p>}

        {/* Member list */}
        <div style={{ flex: 1, overflow: 'auto', padding: '0 20px 20px' }}>
          {members.length === 0 ? (
            <p style={{ textAlign: 'center', color: '#c4bfb4', padding: 20 }}>还没有邀请搭子</p>
          ) : (
            members.map((m) => {
              const badge = statusLabel(m.status)
              return (
                <div key={m.id} style={{
                  display: 'flex', alignItems: 'center', gap: 12,
                  padding: '12px 0', borderBottom: '1px solid #f0ece6',
                }}>
                  <div style={{
                    width: 36, height: 36, borderRadius: '50%', background: '#5BA4B5',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: '#fff', fontWeight: 700, fontSize: 14,
                  }}>
                    {(m.user_display_name || m.user_email || '?')[0].toUpperCase()}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{m.user_display_name || m.user_email}</div>
                    <div style={{ fontSize: 12, color: '#6b6860' }}>{m.user_email} · {m.role === 'editor' ? '可编辑' : '拥有者'}</div>
                  </div>
                  <span style={{
                    fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 12,
                    background: badge.bg, color: badge.color,
                  }}>{badge.text}</span>
                  {m.role !== 'owner' && (
                    <button onClick={() => handleRemove(m.id)} style={{
                      background: 'none', border: 'none', color: '#c4bfb4', fontSize: 16, cursor: 'pointer',
                    }}>×</button>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
