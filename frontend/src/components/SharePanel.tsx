import { useState, useEffect, useRef } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { membersApi, type PlanMember } from '../api/members'
import Modal from './Modal'
import { useToast } from './toast-context'

gsap.registerPlugin(useGSAP)

interface Props {
  planId: string
  canManage: boolean
  onClose: () => void
}

export default function SharePanel({ planId, canManage, onClose }: Props) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const inviteInFlightRef = useRef(false)
  const removeInFlightRef = useRef(false)
  const [members, setMembers] = useState<PlanMember[]>([])
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [removeTarget, setRemoveTarget] = useState<PlanMember | null>(null)
  const [removing, setRemoving] = useState(false)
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
    const normalizedEmail = email.trim()
    if (!normalizedEmail || inviteInFlightRef.current) return
    inviteInFlightRef.current = true
    setError('')
    setLoading(true)
    try {
      const { data } = await membersApi.invite(planId, { email: normalizedEmail, role: 'editor' })
      setMembers(prev => [...prev, data.data])
      setEmail('')
      showToast('邀请已创建，请复制链接发送给搭子', 'success')
    } catch (err: unknown) {
      const response = (err as { response?: { data?: { error?: { message?: string } } } }).response
      setError(response?.data?.error?.message || '邀请失败')
    } finally {
      inviteInFlightRef.current = false
      setLoading(false)
    }
  }

  const handleCopyInvite = async (member: PlanMember) => {
    const name = member.user_display_name || member.user_email || '搭子'
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/invites/${member.id}`)
      showToast('邀请链接已复制', 'success')
    } catch {
      showToast(`无法复制 ${name} 的邀请链接`, 'error')
    }
  }

  const handleRemove = async () => {
    if (!removeTarget || removeInFlightRef.current) return
    removeInFlightRef.current = true
    setRemoving(true)
    try {
      await membersApi.remove(planId, removeTarget.id)
      setMembers(prev => prev.filter(m => m.id !== removeTarget.id))
      setRemoveTarget(null)
      showToast('已移除成员', 'success')
    } catch {
      showToast('移除成员失败', 'error')
    } finally {
      removeInFlightRef.current = false
      setRemoving(false)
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
          <div>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>
              {canManage ? '搭子共享' : '协作成员'}
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
              {canManage ? '邀请注册用户共同编辑这份规划' : '查看正在共同编辑这份规划的成员'}
            </p>
          </div>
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

        {/* Only the owner may invite or remove members. Accepted editors get a
            read-only roster instead of controls that the API would reject. */}
        {canManage ? (
          <>
            <div style={{ padding: '0 20px 8px', display: 'flex', gap: 8 }}>
              <input
                aria-label="搭子邮箱"
                type="email"
                value={email}
                disabled={loading}
                onChange={e => setEmail(e.target.value)}
                placeholder="输入搭子的注册邮箱"
                onKeyDown={e => e.key === 'Enter' && handleInvite()}
                className="input-field"
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 42,
                  borderRadius: 10,
                }}
              />
              <button
                aria-label="邀请搭子"
                onClick={handleInvite}
                disabled={loading || !email.trim()}
                style={{
                  padding: '0 18px',
                  background: 'var(--primary)',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 10,
                  fontWeight: 600,
                  fontSize: 14,
                  cursor: loading || !email.trim() ? 'not-allowed' : 'pointer',
                  opacity: loading || !email.trim() ? 0.55 : 1,
                }}
              >
                {loading ? '邀请中…' : '邀请'}
              </button>
            </div>
            <p style={{ padding: '0 20px 12px', margin: 0, fontSize: 11, color: 'var(--text-muted)' }}>
              创建邀请后，复制链接发送给对方完成接受。
            </p>
          </>
        ) : (
          <p
            style={{
              margin: '0 20px 12px',
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--bg)',
              color: 'var(--text-muted)',
              fontSize: 12,
            }}
          >
            只有规划所有者可以邀请或移除成员
          </p>
        )}
        {error && <p style={{ padding: '0 20px', color: 'var(--accent)', fontSize: 13, margin: 0 }}>{error}</p>}

        {/* Member list */}
        <div style={{ flex: 1, overflow: 'auto', padding: '0 20px 20px' }}>
          {members.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--text-faint)', padding: 20 }}>
              {canManage ? '还没有邀请搭子' : '暂无其他协作成员'}
            </p>
          ) : (
            members.map(m => {
              const badge = statusLabel(m.status)
              return (
                <div
                  key={m.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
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
                  <div style={{ flex: '1 1 150px', minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 14,
                        fontWeight: 700,
                        color: 'var(--text)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {m.user_display_name || m.user_email}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--text-muted)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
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
                  {canManage && m.status === 'pending' && (
                    <button
                      onClick={() => handleCopyInvite(m)}
                      aria-label={`复制 ${m.user_display_name || m.user_email} 的邀请链接`}
                      style={{
                        minHeight: 36,
                        padding: '0 10px',
                        borderRadius: 9,
                        border: '1px solid var(--border)',
                        background: 'var(--surface)',
                        color: 'var(--primary)',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      复制链接
                    </button>
                  )}
                  {/* The API restricts member removal to the plan owner. */}
                  {canManage && m.role !== 'owner' && (
                    <button
                      onClick={() => setRemoveTarget(m)}
                      aria-label={`移除 ${m.user_display_name || m.user_email}`}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-faint)',
                        fontSize: 16,
                        cursor: 'pointer',
                        minWidth: 36,
                        minHeight: 36,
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
      {canManage && removeTarget && (
        <Modal
          title="移除搭子"
          destructive
          confirmDisabled={removing}
          confirmText={removing ? '移除中…' : '移除'}
          onConfirm={handleRemove}
          onCancel={() => {
            if (!removing) setRemoveTarget(null)
          }}
        >
          <p style={{ color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.7 }}>
            将移除 {removeTarget.user_display_name || removeTarget.user_email} 的共享权限。
          </p>
        </Modal>
      )}
    </div>
  )
}
