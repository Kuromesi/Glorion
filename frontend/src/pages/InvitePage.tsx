import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { membersApi } from '../api/members'
import { useAuthStore } from '../stores/auth-store'

export default function InvitePage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const token = useAuthStore(s => s.token)
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!id || !token) return
    // Auto-accept: update member status to accepted
    membersApi
      .update(id, id, { status: 'accepted' })
      .then(() => {
        setStatus('success')
        setMessage('已成功加入规划！')
      })
      .catch((err: any) => {
        setStatus('error')
        setMessage(err.response?.data?.error?.message || '接受邀请失败')
      })
  }, [id, token])

  return (
    <div style={{ maxWidth: 400, margin: '100px auto', padding: 20, textAlign: 'center' }}>
      <h2>{status === 'loading' ? '处理中...' : status === 'success' ? '🎉' : '❌'}</h2>
      <p style={{ color: status === 'error' ? 'var(--accent)' : 'var(--primary)', marginTop: 12 }}>{message}</p>
      {status !== 'loading' && (
        <button
          aria-label="前往我的规划"
          onClick={() => navigate('/plans')}
          style={{
            marginTop: 24,
            minHeight: 44,
            padding: '0 24px',
            background: 'var(--primary)',
            color: '#fff',
            border: 'none',
            borderRadius: 10,
            cursor: 'pointer',
          }}
        >
          前往我的规划
        </button>
      )}
    </div>
  )
}
