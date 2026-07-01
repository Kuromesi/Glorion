import client from './client'
import type { ApiResponse } from '../types/api'
import type { AvailableModel, UserSettings } from '../types/settings'

export const aiApi = {
  getModels: () =>
    client.get<ApiResponse<{ models: AvailableModel[] }>>('/ai/models'),

  getSettings: () =>
    client.get<ApiResponse<UserSettings>>('/users/me/settings'),

  updateSettings: (data: { default_model: string }) =>
    client.patch<ApiResponse<UserSettings>>('/users/me/settings', data),
}
