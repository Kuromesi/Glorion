import { useNavigate, useParams } from 'react-router-dom'
import { useUserProfile, useUserPlans } from '../hooks/use-profile'
import { useAuthStore } from '../stores/auth-store'
import { useToast } from '../components/toast-context'
import RouteArtwork from '../components/plans/RouteArtwork'
import { Skeleton } from '../components/Skeleton'
import type { TripPlan, UserProfileView } from '../types/api'
import './tab-page.css'
import './ProfilePage.css'

function visLabel(v: TripPlan['visibility']): string {
  if (v === 'public') return '公开'
  if (v === 'friends') return '搭子可见'
  return '仅自己'
}

function visBadgeClass(v: TripPlan['visibility']): string {
  if (v === 'public') return 'badge badge-public'
  if (v === 'friends') return 'badge badge-friends'
  return 'badge badge-private'
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso)
    return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月加入`
  } catch {
    return ''
  }
}

function initialOf(name: string): string {
  return name.charAt(0) || '?'
}

export function ProfilePage() {
  const userId = useParams<{ userId: string }>().userId ?? ''
  const me = useAuthStore(s => s.user)
  const { data: p, isLoading, isError } = useUserProfile(userId)
  const { data: plans = [] } = useUserPlans(userId)
  const navigate = useNavigate()
  const { showToast } = useToast()

  if (isLoading) {
    return (
      <main className="tab-page profile-page">
        <div className="tab-page__shell">
          <nav className="topbar" aria-label="页面导航">
            <button type="button" className="iconbtn" aria-label="返回" onClick={() => navigate(-1)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
            </button>
          </nav>
          <div aria-busy="true" aria-label="加载中" style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', padding: '40px 0' }}>
            <Skeleton width={92} height={92} radius={46} />
            <Skeleton width="50%" height={22} />
            <Skeleton width="70%" height={14} />
            <Skeleton width="100%" height={120} style={{ marginTop: 20 }} />
          </div>
        </div>
      </main>
    )
  }

  if (isError || !p) {
    return (
      <main className="tab-page profile-page">
        <div className="tab-page__shell">
          <nav className="topbar" aria-label="页面导航">
            <button type="button" className="iconbtn" aria-label="返回" onClick={() => navigate(-1)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
            </button>
          </nav>
          <div className="profile-empty glass-card" role="status">
            <p>暂时无法加载这位用户的主页</p>
          </div>
        </div>
      </main>
    )
  }

  const relation: UserProfileView['relation'] = p.relation ?? (me?.id === p.id ? 'self' : 'stranger')
  const isSelf = relation === 'self'
  const isFriend = relation === 'friend'

  const stub = () => showToast('即将开放', 'info')

  const showShared = isFriend && (p.shared_trips > 0 || p.mutual_friends.length > 0)

  return (
    <main className="tab-page profile-page">
      <div className="tab-page__shell">
        <nav className="topbar" aria-label="页面导航">
          <button type="button" className="iconbtn" aria-label="返回" onClick={() => navigate(-1)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          </button>
          <button type="button" className="iconbtn" aria-label="更多" onClick={stub}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="5" r="1" />
              <circle cx="12" cy="12" r="1" />
              <circle cx="12" cy="19" r="1" />
            </svg>
          </button>
        </nav>
        {/* identity */}
        <section className="identity" aria-label="个人信息">
          <div className="avatar-xl">
            <span className="avatar-xl__ring"></span>
            {p.avatar_url ? <img src={p.avatar_url} alt={`${p.display_name}的头像`} /> : initialOf(p.display_name)}
          </div>
          <h2>{p.display_name}{isSelf ? <span className="flag">·你</span> : null}</h2>
          <div className="meta-line">
            <span className={`rel-chip${isSelf ? ' is-self' : ''}`}>
              {isSelf ? '这是你的对外主页' : isFriend ? `搭子 · 一起出行 ${p.shared_trips} 次` : '尚未互为搭子'}
            </span>
            <span className="join">{formatDate(p.joined_at)}</span>
          </div>
          {p.bio || p.home_city ? (
            <p className="bio">
              {p.bio ? <>{p.bio}<br /></> : null}
              {p.home_city ? <span className="loc">📍 常驻{p.home_city}</span> : null}
            </p>
          ) : null}
        </section>

        {/* actions */}
        <div className="actions">
          {isFriend ? (
            <>
              <button type="button" className="btn btn--primary" onClick={stub}>邀 ta 一起</button>
              <button type="button" className="btn btn--ghost" aria-label="发消息" onClick={stub}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>
              </button>
            </>
          ) : isSelf ? (
            <>
              <button type="button" className="btn btn--soft" onClick={() => navigate('/profile/edit')}>编辑资料</button>
              <button type="button" className="btn btn--primary" onClick={stub}>分享名片</button>
            </>
          ) : (
            <button type="button" className="btn btn--primary" onClick={stub}>加为搭子</button>
          )}
        </div>

        {/* stats */}
        <div className="sec"><h3>旅行足迹</h3><small>TRAVEL FOOTPRINT</small></div>
        <div className="stat-row">
          <div className="glass-card stat"><div className="num">{p.stats.city_count}</div><div className="lbl">去过的城市</div></div>
          <div className="glass-card stat"><div className="num">{p.stats.public_plan_count}</div><div className="lbl">公开规划</div></div>
          <div className="glass-card stat"><div className="num">{p.stats.total_days}</div><div className="lbl">出行天数</div></div>
        </div>
        {p.cities.length > 0 ? (
          <div className="tagcloud">
            {p.cities.map((c, i) => (
              <span key={c.name} className={`citychip${i < 2 ? ' hot' : ''}`}>{c.name}<span className="n">{c.count}</span></span>
            ))}
          </div>
        ) : null}

        {/* shared — friend only */}
        {showShared ? (
          <section aria-label="你们的交集">
            <div className="sec"><h3>你们的交集</h3><small>IN COMMON</small></div>
            <div className="glass-card shared">
              <div className="txt">
                {p.shared_trips > 0 ? <>一起出行过 <b>{p.shared_trips} 个规划</b></> : <b>还没有一起出行</b>}
                {p.mutual_friends.length > 0 ? (
                  <small>还有 {p.mutual_friends.length} 位共同搭子 · {p.mutual_friends.map(f => f.display_name).join('、')}</small>
                ) : null}
              </div>
              <span className="go" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
            </div>
          </section>
        ) : null}

        {/* plan grid */}
        <div className="sec"><h3>{isSelf ? '我的公开规划' : 'ta 的公开规划'}</h3><small>{plans.length} 个</small></div>
        {plans.length === 0 ? (
          <p className="empty-hint">还没有公开的规划</p>
        ) : (
          <div className="plan-grid">
            {plans.map(plan => (
              <article
                key={plan.id}
                className="plan-card glass-card"
                tabIndex={0}
                role="link"
                aria-label={`打开 ${plan.title}`}
                onClick={() => navigate('/explore/' + plan.id)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate('/explore/' + plan.id) } }}
              >
                <div className="plan-art">
                  <RouteArtwork planId={plan.id} />
                </div>
                <div className="plan-body">
                  <h4>{plan.title}</h4>
                  <div className="sub">
                    {plan.cities.join(' · ')}
                    {plan.start_date ? ` · ${plan.start_date}` : ''}
                    {plan.end_date ? ` – ${plan.end_date}` : ''}
                  </div>
                  <div className="plan-foot">
                    <span className={visBadgeClass(plan.visibility)}>{visLabel(plan.visibility)}</span>
                    <span className="plan-days">
                      <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3.5" width="12" height="10" rx="2" /><path d="M2 6.5h12M5 2v3M11 2v3" /></svg>
                      {plan.day_count} 天
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </main>
  )
}

export default ProfilePage
