import client from './client'
import type { ApiResponse, UserProfile } from '../types/api'

export interface AdminStats {
  total_users: number
  new_users_this_week: number
  total_plans: number
  public_plans: number
  ai_calls_today: number
  custom_models: number
}

export interface AdminUserList {
  users: UserProfile[]
  total: number
}

export interface AdminModelInfo {
  id: string
  name: string
  provider: string
}

export interface AdminSecretHint {
  label: string
  hint: string
}

export interface AdminConfigSnapshot {
  ai_daily_limit: number
  default_model: string
  fast_model: string
  api_format: string
  rate_limit_auth_per_sec: number
  rate_limit_auth_burst: number
  rate_limit_global_per_sec: number
  rate_limit_global_burst: number
  uploads_max_files: number
  uploads_max_file_bytes: number
  uploads_max_body_bytes: number
  auth_access_token_ttl_secs: number
  models: AdminModelInfo[]
  secret_hints: AdminSecretHint[]
}

export interface AdminSettings {
  registration_enabled: boolean
  require_approval: boolean
  system_config: AdminConfigSnapshot
}

// ── Logs ──

export type AuditActorType = 'user' | 'admin' | 'system' | 'agent'

export interface AuditLogEntry {
  id: string
  actor_user_id: string | null
  actor_type: AuditActorType
  actor_name: string
  action: string
  target_type: string
  target_id: string | null
  target_name: string | null
  metadata: Record<string, unknown>
  created_at: string
}

export interface AuditLogList {
  entries: AuditLogEntry[]
  total: number
}

export type AppLogLevel = 'error' | 'warn' | 'info' | 'debug'

export interface AppLogEntry {
  timestamp: string
  level: AppLogLevel
  module: string
  message: string
}

export interface AppLogList {
  entries: AppLogEntry[]
  total: number
  stats: { error: number; warn: number; info: number; debug: number }
}

export const adminApi = {
  stats: () => client.get<ApiResponse<AdminStats>>('/admin/stats'),
  listUsers: (params: { search?: string; limit?: number; offset?: number }) =>
    client.get<ApiResponse<AdminUserList>>('/admin/users', { params }),
  updateUser: (id: string, body: { role?: string; status?: string }) =>
    client.patch<ApiResponse<UserProfile>>(`/admin/users/${id}`, body),
  getSettings: () => client.get<ApiResponse<AdminSettings>>('/admin/settings'),
  setRegistration: (enabled: boolean) =>
    client.patch<ApiResponse<AdminSettings>>('/admin/settings', {
      registration_enabled: enabled,
    }),
  setRequireApproval: (enabled: boolean) =>
    client.patch<ApiResponse<AdminSettings>>('/admin/settings', {
      require_approval: enabled,
    }),
  approveUser: (id: string) => client.post<ApiResponse<UserProfile>>(`/admin/users/${id}/approve`),
  rejectUser: (id: string) => client.post<ApiResponse<UserProfile>>(`/admin/users/${id}/reject`),

  // Logs
  listAuditLogs: (params: { search?: string; action?: string; limit?: number; offset?: number }) =>
    client.get<ApiResponse<AuditLogList>>('/admin/audit-logs', { params }),
  listAppLogs: (params: { level?: string; search?: string; limit?: number }) =>
    client.get<ApiResponse<AppLogList>>('/admin/app-logs', { params }),
  flushAppLogs: () => client.delete<ApiResponse<{ message: string }>>('/admin/app-logs'),
}
