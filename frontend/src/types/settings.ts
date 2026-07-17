export interface AvailableModel {
  id: string
  name: string
  provider: string
  description: string
  tags: string[]
  is_default: boolean
  is_custom?: boolean
}

export interface UserSettings {
  user_id: string
  default_model: string
  ai_memory_enabled: boolean
  updated_at: string
}

export interface CustomModel {
  id: string
  model_id: string
  display_name: string | null
  api_format: 'openai' | 'anthropic'
  base_url: string | null
  key_hint: string
  created_at: string
  updated_at: string
}
