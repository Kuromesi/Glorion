import { useEffect, useMemo, useRef, useState } from 'react'
import { friendsApi, type FeedEvent, type FriendRequest, type Friendship } from '../api/friends'
import { membersApi } from '../api/members'
import AddFriendSheet from '../components/friends/AddFriendSheet'
import FriendFeed from '../components/friends/FriendFeed'
import FriendRequestList from '../components/friends/FriendRequestList'
import FriendRow from '../components/friends/FriendRow'
import FriendsAvatar from '../components/friends/FriendsAvatar'
import Modal from '../components/Modal'
import { Skeleton } from '../components/Skeleton'
import { useToast } from '../components/toast-context'
import {
  useFriendCode,
  useFriendFeed,
  useFriendRequests,
  useFriends,
  useFriendsCache,
  useFriendSuggestions,
} from '../hooks/use-friends'
import { copyToClipboard } from '../utils/clipboard'
import './tab-page.css'
import './FriendsPage.css'

function apiMessage(error: unknown, fallback: string) {
  return (
    (error as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message ?? fallback
  )
}

function FriendsLoading() {
  return (
    <div className="friends-roster friends-glass" aria-busy="true" aria-label="搭子加载中">
      {Array.from({ length: 3 }, (_, index) => (
        <div className="friends-row friends-row--loading" key={index}>
          <Skeleton width={42} height={42} radius={21} />
          <div>
            <Skeleton width={92} height={14} />
            <Skeleton width={118} height={11} style={{ marginTop: 7 }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export default function FriendsPage() {
  const { showToast } = useToast()
  const { data: friends = [], isLoading: friendsLoading, isError: friendsError, refetch: refetchFriends } = useFriends()
  const { data: requests = [], isError: requestsError, refetch: refetchRequests } = useFriendRequests()
  const { data: suggestions = [], isError: suggestionsError, refetch: refetchSuggestions } = useFriendSuggestions()
  const { data: feed = [], isError: feedError, refetch: refetchFeed } = useFriendFeed()
  const { data: friendCode, isError: friendCodeError, refetch: refetchFriendCode } = useFriendCode()
  const cache = useFriendsCache()
  const [requestsOpen, setRequestsOpen] = useState(false)
  const [busyRequestIds, setBusyRequestIds] = useState<Set<string>>(() => new Set())
  const busyRequestsRef = useRef(new Set<string>())
  const sendInFlightRef = useRef(new Set<string>())
  const [pendingFriendCode, setPendingFriendCode] = useState<string | null>(null)
  const [consumingFriendCode, setConsumingFriendCode] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<Friendship | null>(null)
  const [removing, setRemoving] = useState(false)
  const [rotatingFriendCode, setRotatingFriendCode] = useState(false)

  const orderedFriends = useMemo(() => [...friends].sort((a, b) => Number(b.online) - Number(a.online)), [friends])

  useEffect(() => {
    const hashCode = new URLSearchParams(window.location.hash.slice(1)).get('code')?.trim()
    const legacyCode = new URLSearchParams(window.location.search).get('code')?.trim()
    const code = hashCode || legacyCode
    if (!code) return
    window.history.replaceState({}, '', '/friends')
    setPendingFriendCode(code)
  }, [])

  const consumeFriendCode = async () => {
    if (!pendingFriendCode || consumingFriendCode) return
    setConsumingFriendCode(true)
    try {
      const { data } = await friendsApi.send({ friend_code: pendingFriendCode })
      if (data.data.status === 'accepted') cache.addOrReplace(data.data)
      showToast(data.data.status === 'accepted' ? '已成为搭子' : '好友请求已发送', 'success')
      setPendingFriendCode(null)
    } catch (error) {
      showToast(apiMessage(error, '搭子链接无效或请求发送失败'), 'error')
    } finally {
      setConsumingFriendCode(false)
    }
  }

  const sendRequest = async (userId: string) => {
    if (sendInFlightRef.current.has(userId)) return Promise.reject(new Error('request already in flight'))
    sendInFlightRef.current.add(userId)
    try {
      const { data } = await friendsApi.send({ user_id: userId })
      cache.markSuggestion(userId, data.data)
      if (data.data.status === 'accepted') cache.addOrReplace(data.data)
      showToast(data.data.status === 'accepted' ? '已成为搭子' : '好友请求已发送', 'success')
      return data.data
    } catch (error) {
      showToast(apiMessage(error, '好友请求发送失败'), 'error')
      throw error
    } finally {
      sendInFlightRef.current.delete(userId)
    }
  }

  const respond = async (request: FriendRequest, status: 'accepted' | 'declined') => {
    if (busyRequestsRef.current.has(request.id)) return
    busyRequestsRef.current.add(request.id)
    setBusyRequestIds(previous => new Set(previous).add(request.id))
    try {
      const { data } = await friendsApi.respond(request.id, status)
      cache.removeRequest(request.id)
      if (status === 'accepted') {
        cache.addOrReplace(data.data)
        showToast(`已和${request.friend_display_name}成为搭子`, 'success')
      } else {
        showToast('已拒绝好友请求', 'info')
      }
    } catch (error) {
      showToast(apiMessage(error, '处理好友请求失败'), 'error')
    } finally {
      busyRequestsRef.current.delete(request.id)
      setBusyRequestIds(previous => {
        const next = new Set(previous)
        next.delete(request.id)
        return next
      })
    }
  }

  const removeFriend = async () => {
    if (!removeTarget || removing) return
    setRemoving(true)
    try {
      await friendsApi.remove(removeTarget.id)
      cache.remove(removeTarget.id)
      setRemoveTarget(null)
      showToast('已删除搭子', 'success')
    } catch (error) {
      showToast(apiMessage(error, '删除搭子失败'), 'error')
    } finally {
      setRemoving(false)
    }
  }

  const copyLink = async (url: string) => {
    if (await copyToClipboard(url)) {
      showToast('搭子链接已复制', 'success')
    } else {
      showToast('无法复制搭子链接', 'error')
    }
  }

  const rotateFriendCode = async () => {
    if (rotatingFriendCode) return
    if (!window.confirm('重置后，之前分享的搭子链接会立即失效。继续吗？')) return
    setRotatingFriendCode(true)
    try {
      const { data } = await friendsApi.rotateFriendCode()
      cache.setCode(data.data)
      showToast('搭子码已重置，旧链接已失效', 'success')
    } catch (error) {
      showToast(apiMessage(error, '重置搭子码失败'), 'error')
    } finally {
      setRotatingFriendCode(false)
    }
  }

  const handleFeedAction = async (event: FeedEvent) => {
    if (event.type === 'trip_invitation') {
      const planId = event.action?.plan_id ?? event.trip?.id
      const memberId = event.action?.target_id
      if (!planId || !memberId) {
        showToast('这条同行邀请暂时无法处理', 'error')
        return
      }
      try {
        await membersApi.update(planId, memberId, { status: 'accepted' })
        await cache.invalidateSocial()
        showToast('已接受同行邀请', 'success')
      } catch {
        showToast('接受同行邀请失败', 'error')
      }
      return
    }
    showToast('主页与公开规划详情即将开放', 'info')
  }

  return (
    <main className="tab-page friends-page">
      <div className="tab-page__shell">
        <header className="tab-page__head">
          <div>
            <p className="tab-page__kicker">和你一起出发的人</p>
            <h1 className="tab-page__title">
              我的<b>搭子</b>
            </h1>
          </div>
        </header>

        <AddFriendSheet
          friendCode={friendCode}
          friendCodeError={friendCodeError}
          onSend={sendRequest}
          onCopy={copyLink}
          onRetryCode={() => void refetchFriendCode()}
          onRotateCode={rotateFriendCode}
          rotatingCode={rotatingFriendCode}
          onScanFriendCode={setPendingFriendCode}
        />

        {requests.length > 0 ? (
          <button
            type="button"
            className="friends-request-banner"
            onClick={() => setRequestsOpen(true)}
            aria-label={`查看 ${requests.length} 个好友请求`}
          >
            <span className="friends-request-stack">
              {requests.slice(0, 3).map(request => (
                <FriendsAvatar
                  key={request.id}
                  name={request.friend_display_name}
                  avatarUrl={request.friend_avatar_url}
                  size="sm"
                />
              ))}
            </span>
            <span>
              <strong>{requests.length} 个新的好友请求</strong>
              <small>
                {requests
                  .slice(0, 2)
                  .map(request => request.friend_display_name)
                  .join('、')}{' '}
                想加你为搭子
              </small>
            </span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        ) : null}
        {requestsError ? <button onClick={() => void refetchRequests()}>好友请求加载失败，点击重试</button> : null}

        <section aria-labelledby="friend-feed-heading">
          <div className="tab-sec">
            <h2 id="friend-feed-heading">搭子动态</h2>
            <small>此刻</small>
          </div>
          {feedError ? (
            <button onClick={() => void refetchFeed()}>动态加载失败，点击重试</button>
          ) : (
            <FriendFeed events={feed} onAction={handleFeedAction} />
          )}
        </section>

        <section aria-labelledby="all-friends-heading">
          <div className="tab-sec">
            <h2 id="all-friends-heading">全部搭子</h2>
            <small>{friends.length} 位</small>
          </div>
          {friendsLoading ? (
            <FriendsLoading />
          ) : friendsError ? (
            <div className="friends-empty friends-glass">
              <p>搭子列表暂时加载失败</p>
              <button type="button" onClick={() => refetchFriends()}>
                重新加载
              </button>
            </div>
          ) : orderedFriends.length === 0 ? (
            <div className="friends-empty friends-glass">还没有搭子，从上方搜索一个熟悉的人吧。</div>
          ) : (
            <div className="friends-roster friends-glass">
              {orderedFriends.map(friendship => (
                <FriendRow
                  key={friendship.id}
                  friendship={friendship}
                  onRemove={setRemoveTarget}
                  onInvite={() => showToast('请打开一份规划邀请搭子同行', 'info')}
                />
              ))}
            </div>
          )}
        </section>

        {suggestions.length > 0 ? (
          <section aria-labelledby="suggestions-heading">
            <div className="tab-sec">
              <h2 id="suggestions-heading">可能认识</h2>
              <small>共同旅程</small>
            </div>
            <div className="friends-suggestions">
              {suggestions.map(suggestion => (
                <article className="friends-suggestion friends-glass" key={suggestion.user_id}>
                  <FriendsAvatar name={suggestion.display_name} avatarUrl={suggestion.avatar_url} size="sm" />
                  <div>
                    <strong>{suggestion.display_name}</strong>
                    <span>共同 {suggestion.shared_trips} 段旅程</span>
                  </div>
                  <button
                    type="button"
                    disabled={suggestion.status !== null}
                    onClick={() => void sendRequest(suggestion.user_id).catch(() => undefined)}
                  >
                    {suggestion.status ? '已发送' : '加搭子'}
                  </button>
                </article>
              ))}
            </div>
          </section>
        ) : null}
        {suggestionsError ? <button onClick={() => void refetchSuggestions()}>推荐加载失败，点击重试</button> : null}
      </div>

      <FriendRequestList
        requests={requests}
        open={requestsOpen}
        busyIds={busyRequestIds}
        onClose={() => setRequestsOpen(false)}
        onRespond={respond}
      />
      {pendingFriendCode ? (
        <Modal
          title="添加搭子"
          confirmText={consumingFriendCode ? '添加中…' : '确认添加'}
          confirmDisabled={consumingFriendCode}
          onConfirm={consumeFriendCode}
          onCancel={() => {
            if (!consumingFriendCode) setPendingFriendCode(null)
          }}
        >
          <p className="friends-modal-copy">确认使用收到的搭子链接发送好友请求？</p>
        </Modal>
      ) : null}
      {removeTarget ? (
        <Modal
          title="删除搭子"
          destructive
          confirmText={removing ? '删除中…' : '删除'}
          confirmDisabled={removing}
          onConfirm={removeFriend}
          onCancel={() => {
            if (!removing) setRemoveTarget(null)
          }}
        >
          <p className="friends-modal-copy">
            删除 {removeTarget.friend_display_name} 后，双方将不再出现在彼此的搭子列表中。
          </p>
        </Modal>
      ) : null}
    </main>
  )
}
