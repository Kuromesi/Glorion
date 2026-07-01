export interface AvailableModel {
  id: string
  name: string
  provider: string
  icon: string
  description: string
  tags: string[]
  is_default: boolean
}

export interface UserSettings {
  user_id: string
  default_model: string
  updated_at: string
}
