import { useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import type { FriendCode, Friendship } from '../../api/friends'
import { usersApi, type PublicUserSearchResult } from '../../api/users'
import Button from '../ui/Button'
import FriendsAvatar from './FriendsAvatar'
import FriendCodeScanner from './FriendCodeScanner'

type AddTab = 'search' | 'scan' | 'code'

interface AddFriendSheetProps {
  friendCode?: FriendCode
  friendCodeError?: boolean
  onSend: (userId: string) => Promise<Friendship>
  onCopy: (url: string) => Promise<void>
  onRetryCode: () => void
  onRotateCode: () => Promise<void>
  rotatingCode?: boolean
  onScanFriendCode: (code: string) => void
}

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="11" cy="11" r="7" />
    <path d="M21 21l-4-4" />
  </svg>
)
const ScanIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3" />
  </svg>
)
const CodeIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <path d="M14 14h3v3M20 20h.01M17 20h.01M20 17h.01" />
  </svg>
)

function resultActionLabel(result: PublicUserSearchResult) {
  if (result.status === 'accepted') return '已是搭子'
  if (result.status === 'pending' && result.direction === 'outgoing') return '已发送'
  if (result.status === 'pending' && result.direction === 'incoming') return '待你接受'
  return '加搭子'
}

function canSearch(term: string) {
  const normalized = term.trim()
  if (normalized.includes('@')) return normalized.length >= 5
  const digits = normalized.replace(/\D/g, '')
  if (/^[+\d()\-\s]+$/.test(normalized)) return digits.length >= 7
  return Array.from(normalized).length >= 3
}

function shareUrlOrigin(friendCode?: FriendCode) {
  if (!friendCode) return undefined
  try {
    return new URL(friendCode.share_url).origin
  } catch {
    return undefined
  }
}

export default function AddFriendSheet({
  friendCode,
  friendCodeError = false,
  onSend,
  onCopy,
  onRetryCode,
  onRotateCode,
  rotatingCode = false,
  onScanFriendCode,
}: AddFriendSheetProps) {
  const [activeTab, setActiveTab] = useState<AddTab>('search')
  const [term, setTerm] = useState('')
  const [results, setResults] = useState<PublicUserSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState(false)
  const [searchVersion, setSearchVersion] = useState(0)
  const [sendingIds, setSendingIds] = useState<Set<string>>(() => new Set())
  const sendingRef = useRef(new Set<string>())

  useEffect(() => {
    const normalized = term.trim()
    if (!canSearch(normalized)) {
      setResults([])
      setSearching(false)
      setSearchError(false)
      return
    }
    let cancelled = false
    setSearching(true)
    setSearchError(false)
    const timer = window.setTimeout(() => {
      usersApi
        .search(normalized)
        .then(({ data }) => {
          if (!cancelled) setResults(data.data)
        })
        .catch(() => {
          if (!cancelled) {
            setResults([])
            setSearchError(true)
          }
        })
        .finally(() => {
          if (!cancelled) setSearching(false)
        })
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [term, searchVersion])

  const send = async (result: PublicUserSearchResult) => {
    if (sendingRef.current.has(result.user_id) || result.status !== null) return
    sendingRef.current.add(result.user_id)
    setSendingIds(previous => new Set(previous).add(result.user_id))
    try {
      const friendship = await onSend(result.user_id)
      setResults(previous =>
        previous.map(item =>
          item.user_id === result.user_id
            ? { ...item, friendship_id: friendship.id, status: friendship.status, direction: 'outgoing' }
            : item,
        ),
      )
    } catch {
      // The page owns user-facing error reporting. Consume the rejection here so
      // a React click handler never leaks an unhandled promise.
    } finally {
      sendingRef.current.delete(result.user_id)
      setSendingIds(previous => {
        const next = new Set(previous)
        next.delete(result.user_id)
        return next
      })
    }
  }

  const tabs: Array<{ id: AddTab; label: string; icon: React.ReactNode }> = [
    { id: 'search', label: '搜索', icon: <SearchIcon /> },
    { id: 'scan', label: '扫码', icon: <ScanIcon /> },
    { id: 'code', label: '我的码', icon: <CodeIcon /> },
  ]

  return (
    <section className="friends-add friends-glass" aria-label="添加搭子">
      <div className="friends-segments" role="tablist" aria-label="添加搭子的方式">
        {tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={activeTab === tab.id ? 'is-active' : ''}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>
      <div className="friends-add__panel">
        {activeTab === 'search' ? (
          <div role="tabpanel" className="friends-pane friends-pane--search">
            <label className="friends-search-field">
              <SearchIcon />
              <input
                type="search"
                aria-label="搜索搭子"
                value={term}
                onChange={event => setTerm(event.target.value)}
                placeholder="昵称至少 3 字，或输入完整邮箱 / 手机号"
              />
            </label>
            <p className="friends-hint">找到人后发送好友请求，对方接受即成为搭子。</p>
            {searching ? <p className="friends-search-state">正在寻找搭子…</p> : null}
            {searchError ? (
              <p className="friends-search-state" role="alert">
                搜索失败，请重试
                <button type="button" onClick={() => setSearchVersion(version => version + 1)}>
                  重新搜索
                </button>
              </p>
            ) : null}
            {!searching && !searchError && canSearch(term) && results.length === 0 ? (
              <p className="friends-search-state">没有找到匹配的用户</p>
            ) : null}
            {results.length > 0 ? (
              <div className="friends-search-results">
                {results.map(result => {
                  const disabled = result.status !== null || sendingIds.has(result.user_id)
                  return (
                    <div className="friends-search-result" key={result.user_id}>
                      <FriendsAvatar name={result.display_name} avatarUrl={result.avatar_url} size="sm" />
                      <span>{result.display_name}</span>
                      <Button
                        size="sm"
                        disabled={disabled}
                        onClick={() => send(result)}
                        aria-label={`加${result.display_name}为搭子`}
                      >
                        {sendingIds.has(result.user_id) ? '发送中…' : resultActionLabel(result)}
                      </Button>
                    </div>
                  )
                })}
              </div>
            ) : null}
          </div>
        ) : null}
        {activeTab === 'scan' ? (
          <div role="tabpanel" className="friends-pane friends-scan">
            <FriendCodeScanner onScan={onScanFriendCode} expectedOrigin={shareUrlOrigin(friendCode)} />
          </div>
        ) : null}
        {activeTab === 'code' ? (
          <div role="tabpanel" className="friends-pane">
            <div className="friends-code">
              <div className="friends-code__qr">
                {friendCode ? (
                  <QRCodeSVG value={friendCode.share_url} size={94} level="M" marginSize={0} title="我的搭子码" />
                ) : friendCodeError ? (
                  <span className="friends-code__error">搭子码加载失败</span>
                ) : (
                  <span className="friends-code__loading" aria-label="搭子码加载中" />
                )}
              </div>
              <div>
                <h3>我的搭子码</h3>
                <strong>{friendCode?.friend_code ?? (friendCodeError ? '暂不可用' : '加载中…')}</strong>
                <p>让朋友扫码，或把链接发给对方，一点就能加你。</p>
              </div>
            </div>
            {friendCodeError ? (
              <Button variant="secondary" size="sm" onClick={onRetryCode} aria-label="重新加载搭子码">
                重新加载
              </Button>
            ) : null}
            <div className="friends-code-actions">
              <Button
                size="sm"
                className="friends-copy-button"
                disabled={!friendCode || rotatingCode}
                onClick={() => friendCode && onCopy(friendCode.share_url)}
                aria-label="复制搭子链接"
              >
                复制链接
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!friendCode || rotatingCode}
                onClick={() => void onRotateCode()}
                aria-label="重置搭子码"
              >
                {rotatingCode ? '重置中…' : '重置搭子码'}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  )
}
