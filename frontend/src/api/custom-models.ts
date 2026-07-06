import client from './client'
import type { ApiResponse } from '../types/api'
import type { CustomModel } from '../types/settings'

export interface UpsertCustomModel {
  model_id: string
  display_name?: string
  api_format: 'openai' | 'anthropic'
  base_url?: string
  api_key?: string
}

export const customModelsApi = {
  list: () =>
    client.get<ApiResponse<{ models: CustomModel[] }>>('/ai/custom-models'),

  create: (data: UpsertCustomModel) =>
    client.post<ApiResponse<CustomModel>>('/ai/custom-models', data),

  update: (id: string, data: UpsertCustomModel) =>
    client.patch<ApiResponse<CustomModel>>(`/ai/custom-models/${id}`, data),

  remove: (id: string) =>
    client.delete<ApiResponse<{ deleted: boolean }>>(`/ai/custom-models/${id}`),
}
