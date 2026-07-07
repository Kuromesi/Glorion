import { useQuery, useQueryClient } from '@tanstack/react-query'
import { aiApi } from '../api/ai'
import type { AvailableModel, UserSettings } from '../types/settings'

export const aiModelsQueryKey = ['ai', 'models'] as const
export const aiSettingsQueryKey = ['ai', 'settings'] as const

/**
 * Available AI models, shared across the AI chat panel and the settings page so
 * the model list is cached instead of refetched (and flashed) on every mount.
 */
export function useAiModels() {
  return useQuery({
    queryKey: aiModelsQueryKey,
    queryFn: async () => (await aiApi.getModels()).data.data.models,
    staleTime: 5 * 60_000,
  })
}

/**
 * The user's AI settings (default model). Shared/cached so reopening the AI
 * partner selector shows the real default immediately instead of flashing a
 * placeholder model id.
 */
export function useAiSettings() {
  return useQuery({
    queryKey: aiSettingsQueryKey,
    queryFn: async () => (await aiApi.getSettings()).data.data,
    staleTime: 5 * 60_000,
    // Don't retry: the AI panel gates conversation creation on this settling,
    // and falls back to a default model if it fails.
    retry: false,
  })
}

/** Update the cached default model after a successful settings mutation. */
export function useSetDefaultModelCache() {
  const qc = useQueryClient()
  return (modelId: string) =>
    qc.setQueryData<UserSettings>(aiSettingsQueryKey, prev =>
      prev ? { ...prev, default_model: modelId } : prev,
    )
}

export type { AvailableModel, UserSettings }
