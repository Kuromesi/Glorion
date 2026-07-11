import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

import client from './client'
import { friendsApi } from './friends'
import { usersApi } from './users'

describe('friendsApi', () => {
  beforeEach(() => vi.clearAllMocks())

  it('uses the authenticated friendship endpoints', async () => {
    await friendsApi.list()
    await friendsApi.requests()
    await friendsApi.suggestions()
    await friendsApi.feed()
    await friendsApi.friendCode()
    await friendsApi.rotateFriendCode()

    expect(client.get).toHaveBeenNthCalledWith(1, '/friends')
    expect(client.get).toHaveBeenNthCalledWith(2, '/friends/requests')
    expect(client.get).toHaveBeenNthCalledWith(3, '/friends/suggestions')
    expect(client.get).toHaveBeenNthCalledWith(4, '/friends/feed')
    expect(client.get).toHaveBeenNthCalledWith(5, '/me/friend-code')
    expect(client.post).toHaveBeenCalledWith('/me/friend-code/rotate')
  })

  it('sends, responds to, and removes friendships', async () => {
    await friendsApi.send({ user_id: 'user-2' })
    await friendsApi.respond('friendship-1', 'accepted')
    await friendsApi.remove('friendship-1')

    expect(client.post).toHaveBeenCalledWith('/friends', { user_id: 'user-2' })
    expect(client.patch).toHaveBeenCalledWith('/friends/friendship-1', { status: 'accepted' })
    expect(client.delete).toHaveBeenCalledWith('/friends/friendship-1')
  })

  it('searches public user profiles without exposing the search term in the path', async () => {
    await usersApi.search('小林', 20, 0)

    expect(client.get).toHaveBeenCalledWith('/users/search', {
      params: { q: '小林', limit: 20, offset: 0 },
    })
  })
})
