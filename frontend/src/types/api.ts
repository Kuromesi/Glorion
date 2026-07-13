export interface ApiResponse<T> {
  success: boolean
  data: T
  error: { code: string; message: string } | null
  pagination: PaginationInfo | null
}

export interface PaginationInfo {
  page: number
  page_size: number
  total: number
  total_pages: number
}

export interface UserProfile {
  id: string
  email: string | null
  display_name: string
  avatar_url: string | null
  role: string
  status: string
  created_at: string
  bio?: string | null
  home_city?: string | null
}

export interface AuthTokens {
  access_token: string
  expires_in: number
}

export interface TripPlan {
  id: string
  owner_id: string
  title: string
  cities: string[]
  start_date: string | null
  end_date: string | null
  description: string | null
  visibility: 'private' | 'friends' | 'public'
  resource_version: number
  day_count: number
  created_at: string
  updated_at: string
}

export type ProfileRelation = 'self' | 'friend' | 'stranger'

export interface CityCount {
  name: string
  count: number
}

export interface ProfileStats {
  city_count: number
  public_plan_count: number
  total_days: number
}

export interface MutualFriend {
  id: string
  display_name: string
  avatar_url: string | null
}

export interface UserProfileView {
  id: string
  display_name: string
  avatar_url: string | null
  bio: string | null
  home_city: string | null
  joined_at: string
  relation: ProfileRelation
  shared_trips: number
  stats: ProfileStats
  cities: CityCount[]
  mutual_friends: MutualFriend[]
}
