import { useQuery, useQueryClient } from '@tanstack/react-query'
import { friendsApi, type FriendCode, type FeedEvent, type Friendship, type FriendSuggestion } from '../api/friends'

export const friendsQueryKey = ['friends'] as const
export const friendRequestsQueryKey = ['friend-requests'] as const
export const friendSuggestionsQueryKey = ['friend-suggestions'] as const
export const friendFeedQueryKey = ['friend-feed'] as const
export const friendCodeQueryKey = ['friend-code'] as const

const STALE_TIME = 30_000

export function useFriends() {
  return useQuery({
    queryKey: friendsQueryKey,
    queryFn: async () => (await friendsApi.list()).data.data,
    staleTime: STALE_TIME,
  })
}

export function useFriendRequests() {
  return useQuery({
    queryKey: friendRequestsQueryKey,
    queryFn: async () => (await friendsApi.requests()).data.data,
    staleTime: 15_000,
    // The 搭子 tab badge reads this query app-wide, so keep it fresh without a
    // manual refresh: poll every 30s and re-check whenever the tab regains focus.
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  })
}

export function useFriendSuggestions() {
  return useQuery({
    queryKey: friendSuggestionsQueryKey,
    queryFn: async () => (await friendsApi.suggestions()).data.data,
    staleTime: 60_000,
  })
}

export function useFriendFeed() {
  return useQuery({
    queryKey: friendFeedQueryKey,
    queryFn: async () => (await friendsApi.feed()).data.data,
    staleTime: 30_000,
  })
}

export function useFriendCode() {
  return useQuery({
    queryKey: friendCodeQueryKey,
    queryFn: async () => (await friendsApi.friendCode()).data.data,
    staleTime: Infinity,
  })
}

export function useFriendsCache() {
  const queryClient = useQueryClient()
  return {
    addOrReplace: (friendship: Friendship) =>
      queryClient.setQueryData<Friendship[]>(friendsQueryKey, previous => {
        const withoutFriend = (previous ?? []).filter(
          item => item.id !== friendship.id && item.friend_id !== friendship.friend_id,
        )
        return [friendship, ...withoutFriend]
      }),
    remove: (id: string) =>
      queryClient.setQueryData<Friendship[]>(friendsQueryKey, previous =>
        (previous ?? []).filter(item => item.id !== id),
      ),
    removeRequest: (id: string) =>
      queryClient.setQueryData<Friendship[]>(friendRequestsQueryKey, previous =>
        (previous ?? []).filter(item => item.id !== id),
      ),
    markSuggestion: (userId: string, friendship: Friendship) =>
      queryClient.setQueryData<FriendSuggestion[]>(friendSuggestionsQueryKey, previous =>
        (previous ?? []).map(item =>
          item.user_id === userId
            ? { ...item, friendship_id: friendship.id, status: friendship.status, direction: 'outgoing' }
            : item,
        ),
      ),
    invalidateSocial: () =>
      Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: friendSuggestionsQueryKey }),
        queryClient.invalidateQueries({ queryKey: friendFeedQueryKey }),
      ]),
    setCode: (code: FriendCode) => queryClient.setQueryData(friendCodeQueryKey, code),
    prependFeed: (event: FeedEvent) =>
      queryClient.setQueryData<FeedEvent[]>(friendFeedQueryKey, previous => [event, ...(previous ?? [])]),
  }
}
