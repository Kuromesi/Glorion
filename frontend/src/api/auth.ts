import client from './client'
import type { ApiResponse, AuthTokens, UserProfile } from '../types/api'

export const authApi = {
  register: (data: { email: string; password: string; display_name: string }) =>
    client.post<ApiResponse<UserProfile>>('/auth/register', data),
  login: (data: { email: string; password: string }) =>
    client.post<ApiResponse<AuthTokens>>('/auth/login', data),
  me: () => client.get<ApiResponse<UserProfile>>('/users/me'),
}
