import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import './AdminPage.css'
import { useAdminStats, useAdminUsers, useAdminSettings, useUpdateUser, useSetRegistration, useSetRequireApproval, useApproveUser, useRejectUser } from '../hooks/admin'
import { useToast } from '../components/toast-context'
import { useAuthStore } from '../stores/auth-store'
import type { UserProfile } from '../types/api'
import type { AdminConfigSnapshot } from '../api/admin'

const PIN_COLORS = ['#E86F5A', '#1A5C4C', '#5BA4B5', '#F0C27F', '#9B59B6', '#3498DB']
const roleFilters = [
  { key: 'all', label: '全部' },
  { key: 'admin', label: '管理员' },
  { key: 'user', label: '用户' },
  { key: 'pending', label: '待审批' },
  { key: 'disabled', label: '已停用' },
]

function initials(name: string): string {
  return name.trim().slice(0, 1) || '?'
}

export default function AdminPage() {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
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

  const rows: UserProfile[] = (users.data?.users ?? []).filter(u => {
    if (filter === 'all') return true
    if (filter === 'disabled') return u.status === 'disabled'
    if (filter === 'pending') return u.status === 'pending'
    return u.role === filter
  })

  const onToggleRegistration = async () => {
    const next = !(settings.data?.registration_enabled ?? true)
    try {
      await setRegistration.mutateAsync(next)
      showToast(next ? '已开放注册' : '已关闭注册', 'success')
    } catch {
      showToast('操作失败，请重试', 'error')
    }
  }

  const onToggleRequireApproval = async () => {
    const next = !(settings.data?.require_approval ?? false)
    try {
      await setRequireApproval.mutateAsync(next)
      showToast(next ? '已启用审批' : '已关闭审批', 'success')
    } catch {
      showToast('操作失败，请重试', 'error')
    }
  }

  const onApprove = async (u: UserProfile) => {
    try {
      await approveUser.mutateAsync(u.id)
      showToast('已批准用户', 'success')
    } catch {
      showToast('操作失败，请重试', 'error')
    }
  }

  const onReject = async (u: UserProfile) => {
    try {
      await rejectUser.mutateAsync(u.id)
      showToast('已拒绝用户', 'success')
    } catch {
      showToast('操作失败，请重试', 'error')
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
                    <tr key={u.id} className={u.status === 'disabled' ? 'row-muted' : ''}>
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
                        <span className={`badge ${u.status === 'disabled' ? 'badge-disabled' : u.status === 'pending' ? 'badge-pending' : 'badge-active'}`}>
                          {u.status === 'disabled' ? '停用' : u.status === 'pending' ? '待审批' : '活跃'}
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
        </main>
      </div>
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
