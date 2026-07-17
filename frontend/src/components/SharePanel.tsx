import { useState, useEffect, useId, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { membersApi, type PlanCollaborator, type PlanMember } from '../api/members'
import FriendPicker from './friends/FriendPicker'
import Modal from './Modal'
import { useToast } from './toast-context'
import { copyToClipboard } from '../utils/clipboard'
import { apiErrorMessage } from '../utils/api-error'
import './SharePanel.css'

gsap.registerPlugin(useGSAP)

type ShareTab = 'friends' | 'email'

interface TripInfo {
  city?: string
  days?: number | null
  visibility?: 'private' | 'friends' | 'public'
}

interface Props {
  planId: string
  canManage: boolean
  onClose: () => void
  initialTab?: ShareTab
  /** Trip context for the header (你 → 城市 · N天). Optional; falls back to a plain title. */
  trip?: TripInfo
}

const VISIBILITY_LABEL: Record<string, string> = { private: '仅自己', friends: '搭子可见', public: '公开' }
const FOCUSABLE_SELECTOR = 'button, input, textarea, select, [tabindex]'

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    element => !element.hasAttribute('disabled') && element.tabIndex >= 0,
  )
}

export default function SharePanel({ planId, canManage, onClose, initialTab = 'friends', trip }: Props) {
  const titleId = useId()
  const overlayRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const inviteInFlightRef = useRef(false)
  const removeInFlightRef = useRef(false)
  const [members, setMembers] = useState<PlanMember[]>([])
  const [collaborators, setCollaborators] = useState<PlanCollaborator[]>([])
  const [tab, setTab] = useState<ShareTab>(initialTab)
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [invitingFriends, setInvitingFriends] = useState(false)
  const [error, setError] = useState('')
  const [removeTarget, setRemoveTarget] = useState<PlanMember | null>(null)
  const [removing, setRemoving] = useState(false)
  const { showToast } = useToast()

  // Friends already invited (pending) or editing (accepted) show as "已在共享" in the
  // picker. Declined/revoked are excluded so those people can be invited again.
  const existingMemberUserIds = useMemo(
    () => new Set(members.filter(m => m.status === 'pending' || m.status === 'accepted').map(m => m.user_id)),
    [members],
  )

  useGSAP(
    () => {
      if (overlayRef.current) gsap.from(overlayRef.current, { autoAlpha: 0, duration: 0.25 })
      if (panelRef.current) gsap.from(panelRef.current, { y: 60, autoAlpha: 0, duration: 0.3, ease: 'power2.out' })
    },
    { scope: overlayRef },
  )

  useEffect(() => {
    // Owners get the full management roster (emails, statuses); non-owner members
    // get the privacy-safe collaborator list the backend exposes to participants.
    if (canManage) {
      membersApi
        .list(planId)
        .then(({ data }) => setMembers(data.data))
        .catch(() => {
          showToast('共享成员加载失败', 'error')
        })
    } else {
      membersApi
        .collaborators(planId)
        .then(({ data }) => setCollaborators(data.data))
        .catch(() => {
          showToast('协作成员加载失败', 'error')
        })
    }
  }, [planId, canManage, showToast])

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const firstFocusable = panelRef.current ? getFocusableElements(panelRef.current)[0] : null
    firstFocusable?.focus()
    return () => previouslyFocused?.focus()
  }, [])

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key !== 'Tab' || !panelRef.current || removeTarget) return
    const focusable = getFocusableElements(panelRef.current)
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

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
      setError(
        apiErrorMessage(err, '邀请失败', {
          CONFLICT: '这位搭子已在这份规划中',
          NOT_FOUND: '没有找到使用该邮箱的用户',
          FORBIDDEN: '只有规划所有者可以邀请成员',
          VALIDATION_ERROR: '请检查邮箱是否填写正确',
        }),
      )
    } finally {
      inviteInFlightRef.current = false
      setLoading(false)
    }
  }

  const handleInviteFriends = async (userIds: string[]) => {
    if (userIds.length === 0 || invitingFriends) return
    setError('')
    setInvitingFriends(true)
    const invited: PlanMember[] = []
    let failures = 0
    // Invite sequentially so one rejection can't cancel the rest; each success is
    // merged into the roster, which also removes that friend from the picker.
    for (const userId of userIds) {
      try {
        const { data } = await membersApi.invite(planId, { user_id: userId, role: 'editor' })
        invited.push(data.data)
      } catch {
        failures += 1
      }
    }
    if (invited.length > 0) setMembers(prev => [...prev, ...invited])
    if (failures === 0) {
      showToast(`已邀请 ${invited.length} 位搭子`, 'success')
    } else if (invited.length > 0) {
      showToast(`已邀请 ${invited.length} 位，${failures} 位邀请失败`, 'error')
    } else {
      showToast('邀请失败，请稍后再试', 'error')
    }
    setInvitingFriends(false)
  }

  const handleCopyInvite = async (member: PlanMember) => {
    const name = member.user_display_name || member.user_email || '搭子'
    const ok = await copyToClipboard(`${window.location.origin}/invites/${member.id}`)
    if (ok) {
      showToast('邀请链接已复制', 'success')
    } else {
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

  const memberRoster = (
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
  )

  // Read-only roster for non-owner members: avatar + name + role, no emails or
  // invite controls (the backend's collaborator payload carries none of that).
  const collaboratorRoster = (
    <div style={{ flex: 1, overflow: 'auto', padding: '0 20px 20px' }}>
      {collaborators.length === 0 ? (
        <p style={{ textAlign: 'center', color: 'var(--text-faint)', padding: 20 }}>暂无协作成员</p>
      ) : (
        collaborators.map(c => (
          <div
            key={c.user_id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '12px 0',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                background: c.avatar_url ? `center/cover url(${c.avatar_url})` : 'var(--info)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                fontWeight: 700,
                fontSize: 14,
                flexShrink: 0,
              }}
            >
              {c.avatar_url ? '' : (c.display_name || '?')[0].toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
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
                {c.display_name}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.role === 'owner' ? '拥有者' : '可编辑'}</div>
            </div>
          </div>
        ))
      )}
    </div>
  )

  return (
    <div
      ref={overlayRef}
      className="share-panel__overlay"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="share-panel__dialog"
        onMouseDown={event => event.stopPropagation()}
        onKeyDown={handleDialogKeyDown}
      >
        <header className="share-panel__header">
          <span className="share-panel__header-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="9" cy="8" r="3" />
              <path d="M3.8 18c.5-3 2.2-4.6 5.2-4.6 1.3 0 2.4.3 3.2.9M17 8v6m-3-3h6" strokeLinecap="round" />
            </svg>
          </span>
          <div className="share-panel__header-copy">
            <h2 id={titleId}>{canManage ? '邀请搭子共同编辑' : '协作成员'}</h2>
            <p>{canManage ? '选择已有搭子，或通过邮箱邀请新成员。' : '查看正在共同编辑这份规划的成员。'}</p>
          </div>
          <button className="share-panel__close" aria-label="关闭共享面板" onClick={onClose}>
            ×
          </button>
        </header>

        {trip?.city ? (
          <div className="share-panel__trip">
            <span>本次规划</span>
            <strong>{trip.city}</strong>
            <span className="share-panel__trip-meta">
              {trip.days ? `${trip.days} 天 · ` : ''}
              {VISIBILITY_LABEL[trip.visibility ?? 'private']}
            </span>
          </div>
        ) : null}

        {/* Only the owner may invite or remove members. Accepted editors get a
            read-only roster instead of controls that the API would reject. */}
        {canManage ? (
          <>
            <div className="share-panel__tabs" role="tablist" aria-label="邀请方式">
              <button
                id="share-panel-tab-friends"
                type="button"
                role="tab"
                aria-selected={tab === 'friends'}
                aria-controls="share-panel-panel-friends"
                className={tab === 'friends' ? 'is-active' : ''}
                onClick={() => setTab('friends')}
              >
                我的搭子
              </button>
              <button
                id="share-panel-tab-email"
                type="button"
                role="tab"
                aria-selected={tab === 'email'}
                aria-controls="share-panel-panel-email"
                className={tab === 'email' ? 'is-active' : ''}
                onClick={() => setTab('email')}
              >
                邮箱邀请
              </button>
            </div>

            {tab === 'friends' ? (
              <div
                id="share-panel-panel-friends"
                role="tabpanel"
                aria-labelledby="share-panel-tab-friends"
                className="share-panel__tabpanel share-panel__tabpanel--friends"
              >
                <FriendPicker
                  existingMemberUserIds={existingMemberUserIds}
                  onInvite={handleInviteFriends}
                  inviting={invitingFriends}
                />
              </div>
            ) : (
              <div
                id="share-panel-panel-email"
                role="tabpanel"
                aria-labelledby="share-panel-tab-email"
                className="share-panel__tabpanel share-panel__tabpanel--email"
              >
                <div style={{ padding: '4px 20px 8px', display: 'flex', gap: 8 }}>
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
                {error && <p style={{ padding: '0 20px', color: 'var(--error)', fontSize: 13, margin: 0 }}>{error}</p>}
                {memberRoster}
              </div>
            )}
          </>
        ) : (
          <>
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
            {collaboratorRoster}
          </>
        )}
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
