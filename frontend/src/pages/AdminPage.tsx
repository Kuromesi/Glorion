import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import './AdminPage.css'
import { useAdminStats, useAdminUsers, useAdminSettings, useUpdateUser, useSetRegistration, useSetRequireApproval, useApproveUser, useRejectUser, useAuditLogs, useAppLogs, useFlushAppLogs } from '../hooks/admin'
import { useToast } from '../components/toast-context'
import { useAuthStore } from '../stores/auth-store'
import Modal from '../components/Modal'
import type { UserProfile } from '../types/api'
import type { AdminConfigSnapshot, AuditLogEntry, AppLogEntry, AppLogLevel } from '../api/admin'

const PIN_COLORS = ['#E86F5A', '#1A5C4C', '#5BA4B5', '#F0C27F', '#9B59B6', '#3498DB']
const roleFilters = [
  { key: 'all', label: '全部' },
  { key: 'admin', label: '管理员' },
  { key: 'user', label: '用户' },
  { key: 'pending', label: '待审批' },
  { key: 'rejected', label: '已拒绝' },
  { key: 'disabled', label: '已停用' },
]

type PendingAction =
  | { kind: 'approve'; user: UserProfile }
  | { kind: 'reject'; user: UserProfile }
  | { kind: 'toggle-approval'; next: boolean }
  | { kind: 'toggle-registration'; next: boolean }
  | { kind: 'flush-logs' }
  | null

function initials(name: string): string {
  return name.trim().slice(0, 1) || '?'
}

export default function AdminPage() {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [pendingAction, setPendingAction] = useState<PendingAction>(null)
  const [logTab, setLogTab] = useState<'audit' | 'app'>('audit')
  const [auditSearch, setAuditSearch] = useState('')
  const [auditActionFilter, setAuditActionFilter] = useState('')
  const [appSearch, setAppSearch] = useState('')
  const [appLevelFilter, setAppLevelFilter] = useState<AppLogLevel | ''>('')
  const [appLive, setAppLive] = useState(true)
  const { showToast } = useToast()
  const user = useAuthStore(s => s.user)
  const logout = useAuthStore(s => s.logout)
  const navigate = useNavigate()

  const stats = useAdminStats()
  const users = useAdminUsers(search)
  const settings = useAdminSettings()
  const updateUser = useUpdateUser()
  const setRegistration = useSetRegistration()
  const setRequireApproval = useSetRequireApproval()
  const approveUser = useApproveUser()
  const rejectUser = useRejectUser()
  const auditLogs = useAuditLogs({ search: auditSearch || undefined, action: auditActionFilter || undefined })
  const appLogs = useAppLogs({ level: appLevelFilter || undefined, search: appSearch || undefined })
  const flushAppLogs = useFlushAppLogs()

  const rows: UserProfile[] = (users.data?.users ?? []).filter(u => {
    if (filter === 'all') return true
    if (filter === 'disabled') return u.status === 'disabled'
    if (filter === 'pending') return u.status === 'pending'
    if (filter === 'rejected') return u.status === 'rejected'
    return u.role === filter
  })

  const onToggleRegistration = () => {
    const next = !(settings.data?.registration_enabled ?? true)
    setPendingAction({ kind: 'toggle-registration', next })
  }

  const onToggleRequireApproval = () => {
    const next = !(settings.data?.require_approval ?? false)
    setPendingAction({ kind: 'toggle-approval', next })
  }

  const onApprove = (u: UserProfile) => {
    setPendingAction({ kind: 'approve', user: u })
  }

  const onReject = (u: UserProfile) => {
    setPendingAction({ kind: 'reject', user: u })
  }

  const confirmPendingAction = async () => {
    if (!pendingAction) return
    try {
      if (pendingAction.kind === 'approve') {
        await approveUser.mutateAsync(pendingAction.user.id)
        showToast('已批准用户', 'success')
      } else if (pendingAction.kind === 'reject') {
        await rejectUser.mutateAsync(pendingAction.user.id)
        showToast('已拒绝用户', 'success')
      } else if (pendingAction.kind === 'toggle-approval') {
        await setRequireApproval.mutateAsync(pendingAction.next)
        showToast(pendingAction.next ? '已启用审批' : '已关闭审批', 'success')
      } else if (pendingAction.kind === 'toggle-registration') {
        await setRegistration.mutateAsync(pendingAction.next)
        showToast(pendingAction.next ? '已开放注册' : '已关闭注册', 'success')
      } else if (pendingAction.kind === 'flush-logs') {
        await flushAppLogs.mutateAsync()
        showToast('已清空应用日志', 'success')
      }
    } catch {
      showToast('操作失败，请重试', 'error')
    } finally {
      setPendingAction(null)
    }
  }

  const onPromote = async (u: UserProfile) => {
    const nextRole = u.role === 'admin' ? 'user' : 'admin'
    try {
      await updateUser.mutateAsync({ id: u.id, role: nextRole })
      showToast(nextRole === 'admin' ? '已设为管理员' : '已取消管理员', 'success')
    } catch {
      showToast('操作失败，请重试', 'error')
    }
  }

  const onToggleStatus = async (u: UserProfile) => {
    const nextStatus = u.status === 'disabled' ? 'active' : 'disabled'
    try {
      await updateUser.mutateAsync({ id: u.id, status: nextStatus })
      showToast(nextStatus === 'disabled' ? '已停用账户' : '已启用账户', 'success')
    } catch {
      showToast('操作失败，请重试', 'error')
    }
  }

  return (
    <div className="admin-page">
      {/* ── Left Rail ── */}
      <aside className="rail">
        <div className="rail-brand">
          <div className="brand-mark">
            <svg viewBox="0 0 24 24"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
          </div>
          <span className="brand-name">Glorion</span>
        </div>

        <ul className="rail-nav">
          <li>
            <a href="#overview" className="active">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
              概览
            </a>
          </li>
          <li>
            <a href="#users">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
              用户管理
            </a>
          </li>
          <li>
            <a href="#config">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
              系统配置
            </a>
          </li>
          <li>
            <a href="#logs">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
              日志
            </a>
          </li>
        </ul>

        <div className="rail-footer">
          <div className="admin-identity">
            <div className="admin-avatar">{initials(user?.display_name ?? '?')}</div>
            <div className="admin-info">
              <div className="admin-name">{user?.display_name ?? '—'}</div>
              <div className="admin-role-label">管理员</div>
            </div>
          </div>
          <button
            type="button"
            className="admin-logout"
            onClick={() => { logout(); navigate('/login', { replace: true }) }}
          >
            退出登录
          </button>
        </div>
      </aside>

      {/* ── Main Column ── */}
      <div className="main-col">
        <header className="topbar">
          <h1 className="topbar-title">管理后台</h1>
          <div className="topbar-right">
            <div className="topbar-avatar">{initials(user?.display_name ?? '?')}</div>
          </div>
        </header>

        <main className="content">
          {/* ── 概览 ── */}
          <section id="overview">
            <div className="section-header">
              <h2 className="section-title">概览</h2>
              <div className="section-subtitle">核心指标一览</div>
            </div>

            <div className="stats-row">
              {stats.isLoading && <div className="stat-loading">加载中…</div>}
              {stats.isError && <div className="stat-loading">加载统计失败，请刷新重试。</div>}
              {stats.data && (
                <>
                  <StatCard label="用户总数" value={stats.data.total_users} sub={`较上周 +${stats.data.new_users_this_week}`} />
                  <StatCard label="本周新增" value={stats.data.new_users_this_week} />
                  <StatCard label="规划总数" value={stats.data.total_plans} />
                  <StatCard label="公开规划" value={stats.data.public_plans} />
                  <StatCard label="今日 AI 调用" value={stats.data.ai_calls_today} />
                  <StatCard label="自定义模型" value={stats.data.custom_models} />
                </>
              )}
            </div>
          </section>

          {/* ── 用户管理 ── */}
          <section id="users">
            <div className="section-header">
              <h2 className="section-title">用户管理</h2>
              <div className="section-subtitle">查看与管理平台用户</div>
            </div>

            <div className="table-toolbar">
              <div className="search-field">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                <input
                  type="text"
                  placeholder="搜索用户名、邮箱或手机号…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </div>
              <div className="filter-chips">
                {roleFilters.map(f => (
                  <button
                    key={f.key}
                    className={`chip${filter === f.key ? ' active' : ''}`}
                    onClick={() => setFilter(f.key)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="toolbar-spacer" />
              <div className="toggle-row">
                <label className="toggle-switch">
                  <input
                    type="checkbox"
                    checked={settings.data?.require_approval ?? false}
                    onChange={onToggleRequireApproval}
                    disabled={!settings.data || setRequireApproval.isPending}
                  />
                  <span className="toggle-track" />
                </label>
                <div className="toggle-text">
                  <span className="toggle-label">需要审批</span>
                  <span className="toggle-sublabel">新用户需管理员批准后才能使用</span>
                </div>
              </div>
              <div className="toggle-row">
                <label className="toggle-switch">
                  <input
                    type="checkbox"
                    checked={settings.data?.registration_enabled ?? false}
                    onChange={onToggleRegistration}
                    disabled={!settings.data || setRegistration.isPending}
                  />
                  <span className="toggle-track" />
                </label>
                <div className="toggle-text">
                  <span className="toggle-label">开放注册</span>
                  <span className="toggle-sublabel">允许新用户自助注册</span>
                </div>
              </div>
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>用户</th>
                    <th>联系方式</th>
                    <th>角色</th>
                    <th>注册时间</th>
                    <th>状态</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {users.isLoading && (
                    <tr><td colSpan={6} className="empty">加载中…</td></tr>
                  )}
                  {users.isError && (
                    <tr><td colSpan={6} className="empty">加载用户失败，请刷新重试。</td></tr>
                  )}
                  {!users.isLoading && !users.isError && rows.length === 0 && (
                    <tr><td colSpan={6} className="empty">没有匹配的用户。换个搜索词试试。</td></tr>
                  )}
                  {rows.map((u, i) => (
                    <tr key={u.id} className={u.status === 'disabled' || u.status === 'rejected' ? 'row-muted' : ''}>
                      <td>
                        <div className="user-cell">
                          <div className="avatar" style={{ background: PIN_COLORS[i % PIN_COLORS.length] }}>
                            {initials(u.display_name)}
                          </div>
                          <span className="user-name">{u.display_name}</span>
                        </div>
                      </td>
                      <td>{u.email ?? '未绑定'}</td>
                      <td>
                        <span className={`badge ${u.role === 'admin' ? 'badge-admin' : 'badge-user'}`}>
                          {u.role === 'admin' ? '管理员' : '用户'}
                        </span>
                      </td>
                      <td>{u.created_at.slice(0, 10)}</td>
                      <td>
                        <span className={`badge ${u.status === 'disabled' ? 'badge-disabled' : u.status === 'pending' ? 'badge-pending' : u.status === 'rejected' ? 'badge-rejected' : 'badge-active'}`}>
                          {u.status === 'disabled' ? '停用' : u.status === 'pending' ? '待审批' : u.status === 'rejected' ? '已拒绝' : '活跃'}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          {u.status === 'pending' ? (
                            <>
                              <button
                                className="btn-ghost"
                                onClick={() => onApprove(u)}
                                disabled={approveUser.isPending}
                              >
                                批准
                              </button>
                              <button
                                className="btn-ghost danger"
                                onClick={() => onReject(u)}
                                disabled={rejectUser.isPending}
                              >
                                拒绝
                              </button>
                            </>
                          ) : u.status === 'rejected' ? (
                            <button
                              className="btn-ghost"
                              onClick={() => onApprove(u)}
                              disabled={approveUser.isPending}
                            >
                              批准
                            </button>
                          ) : (
                            <>
                              <button
                                className="btn-ghost"
                                onClick={() => onPromote(u)}
                                disabled={updateUser.isPending}
                              >
                                {u.role === 'admin' ? '取消管理员' : '设为管理员'}
                              </button>
                              <button
                                className={`btn-ghost${u.status !== 'disabled' ? ' danger' : ''}`}
                                onClick={() => onToggleStatus(u)}
                                disabled={updateUser.isPending}
                              >
                                {u.status === 'disabled' ? '启用' : '停用'}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* ── 系统配置 (read-only) ── */}
          <section id="config">
            <div className="section-header">
              <h2 className="section-title">系统配置</h2>
              <div className="section-subtitle">平台参数与服务密钥</div>
            </div>

            {settings.isLoading && <div className="stat-loading">加载中…</div>}
            {settings.isError && <div className="stat-loading">加载配置失败，请刷新重试。</div>}
            {settings.data && <ConfigGrid config={settings.data.system_config} />}
          </section>

          {/* ── 日志 ── */}
          <section id="logs">
            <div className="section-header">
              <h2 className="section-title">日志</h2>
              <div className="section-subtitle">审计记录与应用运行日志</div>
            </div>

            {/* Tab bar */}
            <div className="log-tabs">
              <button className={`log-tab${logTab === 'audit' ? ' active' : ''}`} onClick={() => setLogTab('audit')}>
                审计日志
                <span className="tab-count">{auditLogs.data?.total ?? '—'}</span>
              </button>
              <button className={`log-tab${logTab === 'app' ? ' active' : ''}`} onClick={() => setLogTab('app')}>
                应用日志
                <span className="tab-count">{appLogs.data?.total ?? '—'}</span>
              </button>
            </div>

            {/* ── Audit Log Panel ── */}
            {logTab === 'audit' && (
              <>
                <div className="log-filter-bar">
                  <div className="log-search">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                    <input
                      type="text"
                      placeholder="搜索操作、用户或目标…"
                      value={auditSearch}
                      onChange={e => setAuditSearch(e.target.value)}
                    />
                  </div>
                  {[
                    { key: '', label: '全部' },
                    { key: 'approve', label: '审批' },
                    { key: 'login', label: '登录' },
                    { key: 'settings', label: '配置' },
                    { key: 'user_update', label: '用户管理' },
                  ].map(f => (
                    <button
                      key={f.key}
                      className={`filter-chip${auditActionFilter === f.key ? ' active' : ''}`}
                      onClick={() => setAuditActionFilter(f.key)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="audit-log">
                  {auditLogs.isLoading && <div className="log-empty">加载中…</div>}
                  {auditLogs.isError && <div className="log-empty">加载审计日志失败，请刷新重试。</div>}
                  {!auditLogs.isLoading && !auditLogs.isError && (auditLogs.data?.entries.length ?? 0) === 0 && (
                    <div className="log-empty">暂无审计日志。</div>
                  )}
                  {auditLogs.data?.entries.map(entry => (
                    <AuditEntry key={entry.id} entry={entry} />
                  ))}
                  {auditLogs.data && auditLogs.data.total > 30 && (
                    <div className="log-pagination">
                      <span>显示 1–{Math.min(30, auditLogs.data.total)} / 共 {auditLogs.data.total} 条</span>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* ── App Log Panel ── */}
            {logTab === 'app' && (
              <>
                <div className="log-filter-bar">
                  <div className="log-search">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                    <input
                      type="text"
                      placeholder="搜索日志内容…"
                      value={appSearch}
                      onChange={e => setAppSearch(e.target.value)}
                    />
                  </div>
                  {(['error', 'warn', 'info', 'debug'] as const).map(level => (
                    <button
                      key={level}
                      className={`level-pill${appLevelFilter === level ? ' active' : ''} level-${level}`}
                      onClick={() => setAppLevelFilter(appLevelFilter === level ? '' : level)}
                    >
                      {level.toUpperCase()}
                    </button>
                  ))}
                  <div className="filter-sep" />
                  <div className="filter-spacer" />
                  <div className="live-toggle">
                    <span className={`live-dot${appLive ? ' visible' : ''}`} />
                    <span>实时</span>
                    <label className="live-toggle-switch">
                      <input type="checkbox" checked={appLive} onChange={e => setAppLive(e.target.checked)} />
                      <span className="live-track" />
                    </label>
                  </div>
                  <button
                    className="btn-ghost danger"
                    onClick={() => setPendingAction({ kind: 'flush-logs' } as any)}
                    disabled={flushAppLogs.isPending}
                  >
                    清空日志
                  </button>
                </div>

                <AppLogPanel
                  entries={appLogs.data?.entries ?? []}
                  stats={appLogs.data?.stats}
                  isLoading={appLogs.isLoading}
                  isError={appLogs.isError}
                  live={appLive}
                />
              </>
            )}
          </section>
        </main>
      </div>

      {pendingAction?.kind === 'approve' && (
        <Modal
          title="批准用户"
          confirmText="批准"
          onConfirm={confirmPendingAction}
          onCancel={() => setPendingAction(null)}
        >
          <p style={{ color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.7 }}>
            确认批准「{pendingAction.user.display_name}」？批准后该用户即可登录平台。
          </p>
        </Modal>
      )}

      {pendingAction?.kind === 'reject' && (
        <Modal
          title="拒绝用户"
          confirmText="拒绝"
          destructive
          onConfirm={confirmPendingAction}
          onCancel={() => setPendingAction(null)}
        >
          <p style={{ color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.7 }}>
            确认拒绝「{pendingAction.user.display_name}」的注册申请？拒绝后需要手动批准才能恢复。
          </p>
        </Modal>
      )}

      {pendingAction?.kind === 'toggle-approval' && (
        <Modal
          title={pendingAction.next ? '启用审批' : '关闭审批'}
          confirmText="确认"
          destructive={!pendingAction.next}
          onConfirm={confirmPendingAction}
          onCancel={() => setPendingAction(null)}
        >
          <p style={{ color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.7 }}>
            {pendingAction.next
              ? '启用后，所有新注册用户需管理员审批后才能登录。'
              : '关闭后，新注册用户无需审批即可直接登录。'}
          </p>
        </Modal>
      )}

      {pendingAction?.kind === 'toggle-registration' && (
        <Modal
          title={pendingAction.next ? '开放注册' : '关闭注册'}
          confirmText="确认"
          destructive={!pendingAction.next}
          onConfirm={confirmPendingAction}
          onCancel={() => setPendingAction(null)}
        >
          <p style={{ color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.7 }}>
            {pendingAction.next
              ? '开放后，任何人都可以自助注册账号。'
              : '关闭后，新用户将无法注册。'}
          </p>
        </Modal>
      )}

      {pendingAction?.kind === 'flush-logs' && (
        <Modal
          title="清空应用日志"
          confirmText="清空"
          destructive
          onConfirm={confirmPendingAction}
          onCancel={() => setPendingAction(null)}
        >
          <p style={{ color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.7 }}>
            确认清空所有应用日志？清空后无法恢复。
          </p>
        </Modal>
      )}
    </div>
  )
}

function StatCard({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="stat-card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value.toLocaleString()}</div>
      {sub && <div className="stat-delta">{sub}</div>}
    </div>
  )
}

function ConfigGrid({ config }: { config: AdminConfigSnapshot }) {
  return (
    <div className="config-grid">
      {/* AI 用量 */}
      <div className="cfg-card">
        <div className="cfg-header">
          <span className="cfg-title">AI 用量</span>
        </div>
        <div className="cfg-row">
          <span className="cfg-key">每日调用上限</span>
          <span className="cfg-val">{config.ai_daily_limit}</span>
        </div>
        <div className="cfg-row">
          <span className="cfg-key">默认模型</span>
          <span className="cfg-val">{config.default_model}</span>
        </div>
        <div className="cfg-row">
          <span className="cfg-key">快速模型</span>
          <span className="cfg-val">{config.fast_model}</span>
        </div>
        <div className="cfg-row">
          <span className="cfg-key">API 格式</span>
          <span className="cfg-val mono">{config.api_format}</span>
        </div>
      </div>

      {/* 限流 */}
      <div className="cfg-card">
        <div className="cfg-header">
          <span className="cfg-title">限流</span>
        </div>
        <div className="cfg-row">
          <span className="cfg-key">认证请求</span>
          <span className="cfg-val">{config.rate_limit_auth_per_sec}/s <span className="cfg-val-sub">(突发 {config.rate_limit_auth_burst})</span></span>
        </div>
        <div className="cfg-row">
          <span className="cfg-key">全局请求</span>
          <span className="cfg-val">{config.rate_limit_global_per_sec}/s <span className="cfg-val-sub">(突发 {config.rate_limit_global_burst})</span></span>
        </div>
      </div>

      {/* 上传 */}
      <div className="cfg-card">
        <div className="cfg-header">
          <span className="cfg-title">上传</span>
        </div>
        <div className="cfg-row">
          <span className="cfg-key">单次图片数</span>
          <span className="cfg-val">{config.uploads_max_files} 张</span>
        </div>
        <div className="cfg-row">
          <span className="cfg-key">单文件大小</span>
          <span className="cfg-val">{Math.round(config.uploads_max_file_bytes / 1048576)} MB</span>
        </div>
        <div className="cfg-row">
          <span className="cfg-key">请求体上限</span>
          <span className="cfg-val">{Math.round(config.uploads_max_body_bytes / 1048576)} MB</span>
        </div>
      </div>

      {/* 认证 */}
      <div className="cfg-card">
        <div className="cfg-header">
          <span className="cfg-title">认证</span>
        </div>
        <div className="cfg-row">
          <span className="cfg-key">Access Token 有效期</span>
          <span className="cfg-val">{config.auth_access_token_ttl_secs}s</span>
        </div>
      </div>

      {/* 模型列表 */}
      <div className="cfg-card" style={{ gridColumn: 'span 2' }}>
        <div className="cfg-header">
          <span className="cfg-title">模型列表</span>
        </div>
        {config.models.map(m => (
          <div key={m.id} className="cfg-model-item">
            <span className="cfg-model-name">{m.name} <span className="cfg-val-sub">（{m.provider}）</span></span>
          </div>
        ))}
        {config.models.length === 0 && <div className="cfg-row"><span className="cfg-key">暂无模型</span></div>}
      </div>

      {/* 服务密钥 */}
      <div className="cfg-card">
        <div className="cfg-header">
          <span className="cfg-title">服务密钥</span>
          <span className="badge badge-readonly">只读</span>
        </div>
        {config.secret_hints.map(s => (
          <div key={s.label} className="cfg-row">
            <span className="cfg-key">{s.label}</span>
            <span className="cfg-val mono masked">{s.hint}</span>
          </div>
        ))}
        {config.secret_hints.length === 0 && <div className="cfg-row"><span className="cfg-key">无密钥</span></div>}
      </div>
    </div>
  )
}

// ── Audit Log Entry ──

const AUDIT_ACTION_LABELS: Record<string, { verb: string; destructive?: boolean }> = {
  approve: { verb: '批准了' },
  reject: { verb: '拒绝了', destructive: true },
  login: { verb: '登录了' },
  register: { verb: '注册了' },
  settings_update: { verb: '更新了' },
  user_update: { verb: '修改了' },
  rate_limit: { verb: '触发' },
}

function formatRelativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return '刚刚'
  if (mins < 60) return `${mins} 分钟前`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  return `${days} 天前`
}

function AuditEntry({ entry }: { entry: AuditLogEntry }) {
  const [expanded, setExpanded] = useState(false)
  const actorLabel = AUDIT_ACTION_LABELS[entry.action] ?? { verb: entry.action }
  const timeStr = new Date(entry.created_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const hasMeta = Object.keys(entry.metadata).length > 0

  return (
    <div className="audit-entry" onClick={hasMeta ? () => setExpanded(!expanded) : undefined} style={hasMeta ? { cursor: 'pointer' } : undefined}>
      <div className={`audit-actor-dot type-${entry.actor_type}`}>
        {initials(entry.actor_name)}
      </div>
      <div className="audit-body">
        <div className="audit-line">
          <span className="actor-name">{entry.actor_name}</span>{' '}
          <span className={`action-verb${actorLabel.destructive ? ' destructive' : ''}`}>{actorLabel.verb}</span>{' '}
          {entry.target_name && <>
            {entry.target_type === 'user' ? '用户 ' : ''}
            <span className="target">{entry.target_name}</span>
          </>}
          {entry.target_type === 'settings' && <span className="target">系统设置</span>}
          {entry.target_type === 'rate_limit' && <span className="target-badge">限流</span>}
        </div>
        <div className="audit-meta">
          <span className="meta-time">{timeStr}</span>
          <span className={`meta-type type-${entry.actor_type}`}>{entry.actor_type}</span>
        </div>
        {expanded && hasMeta && (
          <div className="audit-detail">
            {Object.entries(entry.metadata).map(([k, v]) => (
              <div key={k}><kbd>{k}</kbd>: {typeof v === 'string' ? v : JSON.stringify(v)}</div>
            ))}
          </div>
        )}
      </div>
      <div className="audit-time-col">{formatRelativeTime(entry.created_at)}</div>
    </div>
  )
}

// ── App Log Panel ──

function AppLogPanel({
  entries,
  stats,
  isLoading,
  isError,
  live,
}: {
  entries: AppLogEntry[]
  stats?: { error: number; warn: number; info: number; debug: number }
  isLoading: boolean
  isError: boolean
  live: boolean
}) {
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (live && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight
    }
  }, [entries.length, live])

  return (
    <div className="app-log">
      <div className="app-log-header">
        <div className="app-log-title">
          <svg className="term-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>
          glorion-api · stdout
        </div>
        {stats && (
          <div className="app-log-stats">
            <span className="app-log-stat"><span className="stat-num s-error">{stats.error}</span> errors</span>
            <span className="app-log-stat"><span className="stat-num s-warn">{stats.warn}</span> warnings</span>
            <span className="app-log-stat"><span className="stat-num s-info">{stats.info}</span> info</span>
          </div>
        )}
      </div>

      <div className="app-log-body" ref={bodyRef}>
        {isLoading && <div className="log-empty-dark">加载中…</div>}
        {isError && <div className="log-empty-dark">加载日志失败。</div>}
        {!isLoading && !isError && entries.length === 0 && (
          <div className="log-empty-dark">暂无日志条目。</div>
        )}
        {entries.map((entry, i) => (
          <div key={`${entry.timestamp}-${i}`} className={`log-line${entry.level === 'error' ? ' is-error' : ''}`}>
            <div className={`log-severity-bar s-${entry.level}`} />
            <div className="log-line-content">
              <span className="log-timestamp">{new Date(entry.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 } as Intl.DateTimeFormatOptions)}</span>
              <span className={`log-level s-${entry.level}`}>{entry.level.toUpperCase()}</span>
              <span className="log-module">{entry.module}</span>
              <span className="log-message">{entry.message}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
