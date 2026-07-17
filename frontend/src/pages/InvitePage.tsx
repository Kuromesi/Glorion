import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { membersApi } from '../api/members'
import { useAuthStore } from '../stores/auth-store'

export default function InvitePage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const token = useAuthStore(s => s.token)
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'declined' | 'error'>('idle')
  const [message, setMessage] = useState('你收到了一份共同编辑旅行规划的邀请。')

  const respond = async (nextStatus: 'accepted' | 'declined') => {
    if (!id || !token) return
    setStatus('loading')
    try {
      await membersApi.update(id, id, { status: nextStatus })
      if (nextStatus === 'accepted') {
        setStatus('success')
        setMessage('已成功加入规划！')
      } else {
        setStatus('declined')
        setMessage('已拒绝这份邀请')
      }
    } catch (err: unknown) {
      const response = (err as { response?: { data?: { error?: { message?: string } } } }).response
      setStatus('error')
      setMessage(response?.data?.error?.message || '处理邀请失败')
    }
  }

  return (
    <div style={{ maxWidth: 400, margin: '100px auto', padding: 20, textAlign: 'center' }}>
      <h2>
        {status === 'idle'
          ? '同行邀请'
          : status === 'loading'
            ? '处理中…'
            : status === 'success'
              ? '🎉'
              : status === 'declined'
                ? '已处理'
                : '❌'}
      </h2>
      <p style={{ color: status === 'error' ? 'var(--error)' : 'var(--primary)', marginTop: 12 }}>{message}</p>
      {status === 'idle' && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 24 }}>
          <button
            aria-label="拒绝邀请"
            onClick={() => respond('declined')}
            style={{
              minHeight: 44,
              padding: '0 20px',
              borderRadius: 10,
              border: '1px solid var(--border)',
              background: 'var(--surface)',
              color: 'var(--text-muted)',
              cursor: 'pointer',
            }}
          >
            暂不加入
          </button>
          <button
            aria-label="接受邀请"
            onClick={() => respond('accepted')}
            style={{
              minHeight: 44,
              padding: '0 24px',
              borderRadius: 10,
              border: 'none',
              background: 'var(--btn-solid)',
              color: 'var(--btn-solid-fg)',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            接受邀请
          </button>
        </div>
      )}
      {(status === 'success' || status === 'declined' || status === 'error') && (
        <button
          aria-label="前往我的规划"
          onClick={() => navigate('/plans')}
          style={{
            marginTop: 24,
            minHeight: 44,
            padding: '0 24px',
            background: 'var(--btn-solid)',
            color: 'var(--btn-solid-fg)',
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
