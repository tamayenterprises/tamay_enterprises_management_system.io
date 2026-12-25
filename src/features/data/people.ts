import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/features/auth/auth-hooks'
import { PROFILE_DIRECTORY_COLUMNS, profileUpdatePayload } from '@/lib/profile-fields'
import { softUnassignAllForProfile } from '@/features/data/assignments'
import { fetchProfile, listProfiles } from '@/features/data/profile-list'
import type { ProfileFormValues } from '@/lib/validations'
import type { Profile, RoleOption, UserRole } from '@/types/database'

function loginAccessWarning(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? '')
  if (message.toLowerCase().includes('failed to send a request to the edge function')) {
    return 'The person was updated in Tamay, but sign-in could not be unlocked yet. Try Activate again in a few minutes.'
  }
  return message || 'The person was updated, but login access could not be changed.'
}

/** Lock or unlock Auth login. Returns a warning if the Edge Function is down; never blocks restore/activate. */
async function setWorkerLoginAccess(workerId: string, action: 'lock' | 'unlock'): Promise<string | undefined> {
  try {
    const { data, error } = await supabase.functions.invoke('manage-auth-access', {
      body: { workerId, action },
    })
    if (data?.error) return loginAccessWarning(new Error(String(data.error)))
    if (error) return loginAccessWarning(error)
    return undefined
  } catch (error) {
    return loginAccessWarning(error)
  }
}

export function useRoles() {
  return useQuery({
    queryKey: ['roles'],
    queryFn: async () => {
      const { data, error } = await supabase.from('roles').select('*').order('sort_order')
      if (error) throw error
      return (data ?? []) as RoleOption[]
    },
  })
}

export function useProfiles(filters?: { role?: UserRole | UserRole[]; search?: string; includeArchived?: boolean }) {
  return useQuery({
    queryKey: ['profiles', filters],
    placeholderData: keepPreviousData,
    queryFn: () =>
      listProfiles({
        roles: filters?.role ? (Array.isArray(filters.role) ? filters.role : [filters.role]) : undefined,
        search: filters?.search,
        includeArchived: filters?.includeArchived,
      }),
  })
}

export function useUpdateProfile() {
  const queryClient = useQueryClient()
  const { profile } = useAuth()

  return useMutation({
    mutationFn: async ({ id, values }: { id: string; values: ProfileFormValues }) => {
      const { error } = await supabase
        .from('profiles')
        .update(profileUpdatePayload(values, profile?.role))
        .eq('id', id)
      if (error) throw error
      return fetchProfile(id)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['profiles'] }),
  })
}

export function usePendingApprovals() {
  return useQuery({
    queryKey: ['profiles', 'pending'],
    queryFn: async () => {
      const pending = await listProfiles({ approvalStatus: 'pending', includeArchived: true })
      return pending.sort((a, b) => b.created_at.localeCompare(a.created_at))
    },
  })
}

export function useApproveUser() {
  const queryClient = useQueryClient()
  const { profile } = useAuth()

  return useMutation({
    mutationFn: async ({ id, approve }: { id: string; approve: boolean }) => {
      const { error } = await supabase
        .from('profiles')
        .update({
          approval_status: approve ? 'approved' : 'rejected',
          is_active: approve,
        })
        .eq('id', id)
      if (error) throw error
      const approvedProfile = await fetchProfile(id)

      if (approve && approvedProfile.organization_id) {
        await supabase.from('notifications').insert({
          organization_id: approvedProfile.organization_id,
          recipient_id: id,
          title: 'Account approved',
          message: 'Your Tamay Enterprises account has been approved. You can now access the system.',
          link: '/dashboard',
        })
      }

      if (profile?.organization_id) {
        await supabase.from('activity_log').insert({
          organization_id: profile.organization_id,
          actor_id: profile.id,
          entity_type: 'profile',
          entity_id: id,
          action: approve ? 'approved_user' : 'rejected_user',
          metadata: {
            email: approvedProfile.email,
            role: approvedProfile.role,
          },
        })
      }

      return approvedProfile
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profiles'] })
      queryClient.invalidateQueries({ queryKey: ['activity-log'] })
    },
  })
}

export function useUpdatePmPageAccess() {
  const queryClient = useQueryClient()
  const { profile } = useAuth()

  return useMutation({
    mutationFn: async ({ id, pages }: { id: string; pages: string[] }) => {
      const { error } = await supabase.from('profiles').update({ granted_pages: pages }).eq('id', id)
      if (error) throw error

      if (profile?.organization_id) {
        await supabase.from('activity_log').insert({
          organization_id: profile.organization_id,
          actor_id: profile.id,
          entity_type: 'profile',
          entity_id: id,
          action: 'updated_page_access',
          metadata: { pages },
        })
      }

      return fetchProfile(id)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profiles'] })
      queryClient.invalidateQueries({ queryKey: ['activity-log'] })
    },
  })
}

export function useUpdateUserRole() {
  const queryClient = useQueryClient()
  const { profile } = useAuth()

  return useMutation({
    mutationFn: async ({ id, role }: { id: string; role: UserRole }) => {
      const { error } = await supabase.from('profiles').update({ role }).eq('id', id)
      if (error) throw error

      if (profile?.organization_id) {
        await supabase.from('activity_log').insert({
          organization_id: profile.organization_id,
          actor_id: profile.id,
          entity_type: 'profile',
          entity_id: id,
          action: 'updated_role',
          metadata: { role },
        })
      }

      return fetchProfile(id)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profiles'] })
      queryClient.invalidateQueries({ queryKey: ['activity-log'] })
    },
  })
}

export function useAdminSetUserAccess() {
  const queryClient = useQueryClient()
  const { profile } = useAuth()

  return useMutation({
    mutationFn: async ({
      id,
      isActive,
      archived,
      approvalStatus,
    }: {
      id: string
      isActive?: boolean
      archived?: boolean
      approvalStatus?: Profile['approval_status']
    }) => {
      const payload: Record<string, unknown> = {}
      if (typeof isActive === 'boolean') {
        const current = await fetchProfile(id)
        if (isActive && current.archived_at) {
          throw new Error('Restore the archived profile before activating the account.')
        }
        payload.is_active = isActive
      }
      if (typeof archived === 'boolean') {
        payload.archived_at = archived ? new Date().toISOString() : null
        if (archived) payload.is_active = false
      }
      if (approvalStatus) {
        const current = await fetchProfile(id)
        if (approvalStatus === 'approved' && current.archived_at) {
          throw new Error('Restore the archived profile before approving or activating the account.')
        }
        payload.approval_status = approvalStatus
        if (approvalStatus === 'approved' && !current.archived_at) payload.is_active = true
      }

      const { error } = await supabase.from('profiles').update(payload).eq('id', id)
      if (error) throw error

      // Removing someone from Tamay also pulls them off active jobs (replace / done).
      let unassignedCount = 0
      let loginWarning: string | undefined
      if (archived === true && profile?.id) {
        unassignedCount = await softUnassignAllForProfile(
          id,
          profile.id,
          profile.organization_id,
        )
        loginWarning = await setWorkerLoginAccess(id, 'lock')
      }
      if (isActive === false || approvalStatus === 'rejected') {
        loginWarning = await setWorkerLoginAccess(id, 'lock')
      }
      if (isActive === true || approvalStatus === 'approved') {
        const updated = await fetchProfile(id)
        if (updated.approval_status === 'approved' && updated.is_active && !updated.archived_at) {
          loginWarning = await setWorkerLoginAccess(id, 'unlock')
        }
      }

      if (profile?.organization_id) {
        await supabase.from('activity_log').insert({
          organization_id: profile.organization_id,
          actor_id: profile.id,
          entity_type: 'profile',
          entity_id: id,
          action: archived === true ? 'removed_user' : 'updated_access',
          metadata: { ...payload, unassigned_projects: unassignedCount },
        })
      }

      return { profile: await fetchProfile(id), unassignedCount, loginWarning }
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['profiles'] })
      queryClient.invalidateQueries({ queryKey: ['activity-log'] })
      queryClient.invalidateQueries({ queryKey: ['worker-eligibility'] })
      queryClient.invalidateQueries({ queryKey: ['worker-status'] })
      queryClient.invalidateQueries({ queryKey: ['profile-assignments', vars.id] })
      queryClient.invalidateQueries({ queryKey: ['project-assignments'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
    },
  })
}

export function useWorkerEligibility(workerId?: string | null) {
  return useQuery({
    queryKey: ['worker-eligibility', workerId],
    enabled: Boolean(workerId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_worker_eligibility', {
        p_user_id: workerId!,
      })
      if (error) throw error
      return data as import('@/lib/worker-eligibility').WorkerEligibility
    },
  })
}

export function useSetWorkerStatus() {
  const queryClient = useQueryClient()
  const { profile } = useAuth()
  return useMutation({
    mutationFn: async ({
      workerId,
      action,
      reason,
    }: {
      workerId: string
      action: 'activate' | 'deactivate' | 'archive' | 'restore' | 'approve'
      reason: string
    }) => {
      const runStatus = async (nextAction: typeof action) => {
        const { data, error } = await supabase.rpc('set_worker_status', {
          p_worker_id: workerId,
          p_action: nextAction,
          p_reason: reason,
        })
        if (error) throw error
        return data as {
          ok: boolean
          message?: string
          eligibility?: import('@/lib/worker-eligibility').WorkerEligibility
          profile?: Profile
        }
      }

      const data = await runStatus(action)

      let unassignedCount = 0
      let loginWarning: string | undefined
      if (action === 'archive' && profile?.id) {
        unassignedCount = await softUnassignAllForProfile(
          workerId,
          profile.id,
          profile.organization_id,
        )
        loginWarning = await setWorkerLoginAccess(workerId, 'lock')
      }
      if (action === 'deactivate') {
        loginWarning = await setWorkerLoginAccess(workerId, 'lock')
      }
      if (action === 'activate' || action === 'approve') {
        const updated = await fetchProfile(workerId)
        if (updated.approval_status === 'approved' && updated.is_active && !updated.archived_at) {
          loginWarning = await setWorkerLoginAccess(workerId, 'unlock')
        }
      }

      return {
        ...data,
        unassignedCount,
        loginWarning,
      }
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['profiles'] })
      queryClient.invalidateQueries({ queryKey: ['worker-eligibility', vars.workerId] })
      queryClient.invalidateQueries({ queryKey: ['activity-log'] })
      queryClient.invalidateQueries({ queryKey: ['worker-status-history'] })
      queryClient.invalidateQueries({ queryKey: ['worker-status'] })
      if (vars.action === 'archive') {
        queryClient.invalidateQueries({ queryKey: ['profile-assignments', vars.workerId] })
        queryClient.invalidateQueries({ queryKey: ['project-assignments'] })
        queryClient.invalidateQueries({ queryKey: ['projects'] })
      }
    },
  })
}

export function useWorkerStatusHistory(workerId?: string | null) {
  return useQuery({
    queryKey: ['worker-status-history', workerId],
    enabled: Boolean(workerId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('worker_status_history')
        .select(`*, changer:profiles!changed_by(${PROFILE_DIRECTORY_COLUMNS})`)
        .eq('worker_id', workerId!)
        .order('created_at', { ascending: false })
        .limit(20)
      if (error) throw error
      return data ?? []
    },
  })
}

