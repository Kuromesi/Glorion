import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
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
  const navigate = useNavigate()
  const { showToast } = useToast()
  const { data: friends = [], isLoading: friendsLoading, isError: friendsError, refetch: refetchFriends } = useFriends()
  const { data: requests = [] } = useFriendRequests()
  const { data: suggestions = [] } = useFriendSuggestions()
  const { data: feed = [] } = useFriendFeed()
  const { data: friendCode } = useFriendCode()
  const cache = useFriendsCache()
  const [requestsOpen, setRequestsOpen] = useState(false)
  const [busyRequestIds, setBusyRequestIds] = useState<Set<string>>(() => new Set())
  const busyRequestsRef = useRef(new Set<string>())
  const sendInFlightRef = useRef(new Set<string>())
  const consumedCodeRef = useRef<string | null>(null)
  const [removeTarget, setRemoveTarget] = useState<Friendship | null>(null)
  const [removing, setRemoving] = useState(false)

  const orderedFriends = useMemo(() => [...friends].sort((a, b) => Number(b.online) - Number(a.online)), [friends])

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('code')?.trim()
    if (!code || consumedCodeRef.current === code) return
    consumedCodeRef.current = code
    friendsApi
      .send({ friend_code: code })
      .then(({ data }) => {
        if (data.data.status === 'accepted') cache.addOrReplace(data.data)
        showToast(data.data.status === 'accepted' ? '已成为搭子' : '好友请求已发送', 'success')
        navigate('/friends', { replace: true })
      })
      .catch(error => showToast(apiMessage(error, '搭子链接无效或请求发送失败'), 'error'))
  }, [cache, navigate, showToast])

  const sendRequest = async (userId: string) => {
    if (sendInFlightRef.current.has(userId)) throw new Error('request already in flight')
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
    try {
      await navigator.clipboard.writeText(url)
      showToast('搭子链接已复制', 'success')
    } catch {
      showToast('无法复制搭子链接', 'error')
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
    if (event.online && event.is_editing) {
      showToast('请从你自己的规划中邀请这位搭子同行', 'info')
      return
    }
    showToast('主页与公开规划详情即将开放', 'info')
  }

  return (
    <main className="friends-page">
      <div className="friends-ambient" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      <div className="friends-screen">
        <header className="friends-top">
          <div>
            <span>GLORION · 搭子</span>
            <h1>
              我的<b>搭子</b>
            </h1>
          </div>
        </header>

        <AddFriendSheet friendCode={friendCode} onSend={sendRequest} onCopy={copyLink} />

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

        <section aria-labelledby="friend-feed-heading">
          <div className="friends-section-heading">
            <h2 id="friend-feed-heading">搭子动态</h2>
            <span>FRIENDS · NOW</span>
          </div>
          <FriendFeed events={feed} onAction={handleFeedAction} />
        </section>

        <section aria-labelledby="all-friends-heading">
          <div className="friends-section-heading">
            <h2 id="all-friends-heading">全部搭子</h2>
            <span>ALL · {friends.length}</span>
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
            <div className="friends-section-heading">
              <h2 id="suggestions-heading">可能认识</h2>
              <span>SHARED TRIPS</span>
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
                    onClick={() => sendRequest(suggestion.user_id)}
                  >
                    {suggestion.status ? '已发送' : '加搭子'}
                  </button>
                </article>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <FriendRequestList
        requests={requests}
        open={requestsOpen}
        busyIds={busyRequestIds}
        onClose={() => setRequestsOpen(false)}
        onRespond={respond}
      />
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
