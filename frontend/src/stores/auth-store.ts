import { create } from 'zustand'
import type { UserProfile } from '../types/api'

interface AuthState {
  user: UserProfile | null
  token: string | null
  setAuth: (user: UserProfile, token: string) => void
  updateUser: (user: UserProfile) => void
  logout: () => void
}

export const useAuthStore = create<AuthState>(set => ({
  user: null,
  token: localStorage.getItem('access_token'),
  setAuth: (user, token) => {
    localStorage.setItem('access_token', token)
    set({ user, token })
  },
  updateUser: user => set({ user: { ...user } }),
  logout: () => {
    localStorage.removeItem('access_token')
    set({ user: null, token: null })
  },
}))
