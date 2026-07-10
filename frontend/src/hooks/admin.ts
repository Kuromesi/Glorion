import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { adminApi } from '../api/admin'

export function useAdminStats() {
  return useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: async () => (await adminApi.stats()).data.data,
  })
}

export function useAdminUsers(search: string) {
  return useQuery({
    queryKey: ['admin', 'users', search],
    queryFn: async () =>
      (await adminApi.listUsers({ search: search || undefined, limit: 20, offset: 0 })).data.data,
  })
}

export function useAdminSettings() {
  return useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: async () => (await adminApi.getSettings()).data.data,
  })
}

export function useUpdateUser() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; role?: string; status?: string }) =>
      adminApi.updateUser(vars.id, { role: vars.role, status: vars.status }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      qc.invalidateQueries({ queryKey: ['admin', 'stats'] })
    },
  })
}

export function useSetRegistration() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (enabled: boolean) => adminApi.setRegistration(enabled),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'settings'] }),
  })
}

export function useSetRequireApproval() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (enabled: boolean) => adminApi.setRequireApproval(enabled),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'settings'] }),
  })
}

export function useApproveUser() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => adminApi.approveUser(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      qc.invalidateQueries({ queryKey: ['admin', 'stats'] })
    },
  })
}

export function useRejectUser() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => adminApi.rejectUser(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      qc.invalidateQueries({ queryKey: ['admin', 'stats'] })
    },
  })
}

// ── Logs ──

export function useAuditLogs(params: { search?: string; action?: string; limit?: number; offset?: number }) {
  return useQuery({
    queryKey: ['admin', 'audit-logs', params],
    queryFn: async () =>
      (await adminApi.listAuditLogs({ ...params, limit: params.limit ?? 30, offset: params.offset ?? 0 }))
        .data.data,
  })
}

export function useAppLogs(params: { level?: string; search?: string; limit?: number }) {
  return useQuery({
    queryKey: ['admin', 'app-logs', params],
    queryFn: async () =>
      (await adminApi.listAppLogs({ ...params, limit: params.limit ?? 200 })).data.data,
    refetchInterval: 5000,
  })
}

export function useFlushAppLogs() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => adminApi.flushAppLogs(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'app-logs'] }),
  })
}
