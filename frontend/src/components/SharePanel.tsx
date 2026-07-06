import { useState, useEffect, useRef } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { membersApi, type PlanMember } from '../api/members'
import Modal from './Modal'
import { useToast } from './toast-context'

gsap.registerPlugin(useGSAP)

interface Props {
  planId: string
  onClose: () => void
}

export default function SharePanel({ planId, onClose }: Props) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [members, setMembers] = useState<PlanMember[]>([])
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [removeTarget, setRemoveTarget] = useState<PlanMember | null>(null)
  const { showToast } = useToast()

  useGSAP(
    () => {
      if (overlayRef.current) gsap.from(overlayRef.current, { autoAlpha: 0, duration: 0.25 })
      if (panelRef.current) gsap.from(panelRef.current, { y: 60, autoAlpha: 0, duration: 0.3, ease: 'power2.out' })
    },
    { scope: overlayRef },
  )

  useEffect(() => {
    membersApi
      .list(planId)
      .then(({ data }) => setMembers(data.data))
      .catch(() => {
        showToast('共享成员加载失败', 'error')
      })
  }, [planId, showToast])

  const handleInvite = async () => {
    if (!email.trim()) return
    setError('')
    setLoading(true)
    try {
      const { data } = await membersApi.invite(planId, { email, role: 'editor' })
      setMembers(prev => [...prev, data.data])
      setEmail('')
    } catch (err: any) {
      setError(err.response?.data?.error?.message || '邀请失败')
    } finally {
      setLoading(false)
    }
  }

  const handleRemove = async () => {
    if (!removeTarget) return
    try {
      await membersApi.remove(planId, removeTarget.id)
      setMembers(prev => prev.filter(m => m.id !== removeTarget.id))
      setRemoveTarget(null)
      showToast('已移除成员', 'success')
    } catch {
      showToast('移除成员失败', 'error')
    }
  }

  const statusLabel = (s: string) => {
    switch (s) {
      case 'pending':
        return { text: '待接受', bg: '#FFF3CD', color: '#856404' }
      case 'accepted':
        return { text: '已加入', bg: 'color-mix(in srgb, var(--primary) 10%, transparent)', color: 'var(--primary)' }
      case 'declined':
        return { text: '已拒绝', bg: 'var(--bg)', color: 'var(--text-muted)' }
      case 'revoked':
        return { text: '已撤销', bg: 'var(--bg)', color: 'var(--text-muted)' }
      default:
        return { text: s, bg: 'var(--bg)', color: 'var(--text-muted)' }
    }
  }

  return (
    <div
      ref={overlayRef}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.4)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }}
    >
      <div
        ref={panelRef}
        style={{
          background: 'var(--surface)',
          borderRadius: '20px 20px 0 0',
          width: '100%',
          maxWidth: 500,
          maxHeight: '70vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Header */}
        <div
          style={{ padding: '20px 20px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>搭子共享</h3>
          <button
            aria-label="关闭共享面板"
            onClick={onClose}
            style={{
              minWidth: 44,
              minHeight: 44,
              background: 'none',
              border: 'none',
              fontSize: 20,
              cursor: 'pointer',
              color: 'var(--text-muted)',
            }}
          >
            ×
          </button>
        </div>

        {/* Invite form */}
        <div style={{ padding: '0 20px 16px', display: 'flex', gap: 8 }}>
          <input
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="输入搭子的邮箱"
            onKeyDown={e => e.key === 'Enter' && handleInvite()}
            className="input-field"
            style={{
              flex: 1,
              height: 42,
              borderRadius: 10,
            }}
          />
          <button
            onClick={handleInvite}
            disabled={loading}
            style={{
              padding: '0 18px',
              background: 'var(--primary)',
              color: '#fff',
              border: 'none',
              borderRadius: 10,
              fontWeight: 600,
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            {loading ? '...' : '邀请'}
          </button>
        </div>
        {error && <p style={{ padding: '0 20px', color: 'var(--accent)', fontSize: 13, margin: 0 }}>{error}</p>}

        {/* Member list */}
        <div style={{ flex: 1, overflow: 'auto', padding: '0 20px 20px' }}>
          {members.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--text-faint)', padding: 20 }}>还没有邀请搭子</p>
          ) : (
            members.map(m => {
              const badge = statusLabel(m.status)
              return (
                <div
                  key={m.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '12px 0',
                    borderBottom: '1px solid var(--border)',
                  }}
                >
                  {/* Avatar */}
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: '50%',
                      background: 'var(--info)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#fff',
                      fontWeight: 700,
                      fontSize: 14,
                      flexShrink: 0,
                    }}
                  >
                    {(m.user_display_name || m.user_email || '?')[0].toUpperCase()}
                  </div>
                  {/* Info */}
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
                      {m.user_display_name || m.user_email}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {m.user_email} · {m.role === 'editor' ? '可编辑' : '拥有者'}
                    </div>
                  </div>
                  {/* Status badge */}
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      padding: '3px 8px',
                      borderRadius: 12,
                      background: badge.bg,
                      color: badge.color,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {badge.text}
                  </span>
                  {/* Remove button */}
                  {m.role !== 'owner' && (
                    <button
                      onClick={() => setRemoveTarget(m)}
                      aria-label={`移除 ${m.user_display_name || m.user_email}`}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-faint)',
                        fontSize: 16,
                        cursor: 'pointer',
                        minWidth: 44,
                        minHeight: 44,
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>
      {removeTarget && (
        <Modal
          title="移除搭子"
          confirmText="移除"
          destructive
          onConfirm={handleRemove}
          onCancel={() => setRemoveTarget(null)}
        >
          <p style={{ color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.7 }}>
            将移除 {removeTarget.user_display_name || removeTarget.user_email} 的共享权限。
          </p>
        </Modal>
      )}
    </div>
  )
}
