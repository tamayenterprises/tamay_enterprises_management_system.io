import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { PROFILE_DIRECTORY_COLUMNS } from '@/lib/profile-fields'
import { easternWorkDateKey } from '@/lib/daily-project-closeout'
import { useAuth } from '@/features/auth/auth-hooks'
import type { DailyProjectCloseout } from '@/types/database'

const CLOSEOUT_SELECT = `
  *,
  project:projects(id, name),
  responsible:profiles!responsible_profile_id(${PROFILE_DIRECTORY_COLUMNS}),
  override_approver:profiles!override_by(${PROFILE_DIRECTORY_COLUMNS})
`

function asCloseout(row: unknown): DailyProjectCloseout {
  return row as DailyProjectCloseout
}

export function useProjectDailyCloseout(projectId?: string, workDate?: string) {
  const dateKey = workDate || easternWorkDateKey()
  return useQuery({
    queryKey: ['daily-project-closeout', projectId, dateKey],
    enabled: Boolean(projectId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('daily_project_closeouts')
        .select(CLOSEOUT_SELECT)
        .eq('project_id', projectId!)
        .eq('work_date', dateKey)
        .maybeSingle()
      if (error) throw error
      return data ? asCloseout(data) : null
    },
  })
}

export function useMyDailyCloseoutsToday() {
  const { profile } = useAuth()
  const dateKey = easternWorkDateKey()
  return useQuery({
    queryKey: ['my-daily-closeouts', profile?.id, dateKey],
    enabled: Boolean(profile?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('daily_project_closeouts')
        .select(CLOSEOUT_SELECT)
        .eq('responsible_profile_id', profile!.id)
        .eq('work_date', dateKey)
      if (error) throw error
      return (data ?? []).map(asCloseout)
    },
  })
}

export function usePreviousDailyCloseout(projectId?: string) {
  const today = easternWorkDateKey()
  return useQuery({
    queryKey: ['previous-daily-closeout', projectId, today],
    enabled: Boolean(projectId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('daily_project_closeouts')
        .select(CLOSEOUT_SELECT)
        .eq('project_id', projectId!)
        .lt('work_date', today)
        .not('completed_at', 'is', null)
        .order('work_date', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return data ? asCloseout(data) : null
    },
  })
}

function invalidateCloseoutQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  projectId: string,
  workDate?: string | null,
) {
  const dateKey = workDate || easternWorkDateKey()
  void queryClient.invalidateQueries({ queryKey: ['daily-project-closeout', projectId, dateKey] })
  void queryClient.invalidateQueries({ queryKey: ['my-daily-closeouts'] })
  void queryClient.invalidateQueries({ queryKey: ['previous-daily-closeout', projectId] })
}

export function useSetDailyUpdateResponsible() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      projectId,
      profileId,
      workDate,
    }: {
      projectId: string
      profileId: string
      workDate?: string
    }) => {
      const { data, error } = await supabase.rpc('set_daily_update_responsible', {
        p_project_id: projectId,
        p_profile_id: profileId,
        p_work_date: workDate ?? easternWorkDateKey(),
      })
      if (error) throw error
      return asCloseout(data)
    },
    onSuccess: (row) => {
      invalidateCloseoutQueries(queryClient, row.project_id, row.work_date)
    },
  })
}

export function useClearDailyUpdateResponsible() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ projectId, workDate }: { projectId: string; workDate?: string }) => {
      const { data, error } = await supabase.rpc('clear_daily_update_responsible', {
        p_project_id: projectId,
        p_work_date: workDate ?? easternWorkDateKey(),
      })
      if (error) throw error
      return asCloseout(data)
    },
    onSuccess: (row) => {
      invalidateCloseoutQueries(queryClient, row.project_id, row.work_date)
    },
  })
}

export function useCompleteDailyProjectCloseout() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: {
      projectId: string
      workCompleted: string
      nextWorkdayPlan: string
      materialsNeeded?: string | null
      noMaterialsNeeded?: boolean
      toolsNeeded?: string | null
      noToolsNeeded?: boolean
      issuesNotes?: string | null
      noIssues?: boolean
      projectNoteId?: string | null
      internalProjectNoteId?: string | null
      workDate?: string
    }) => {
      const payload: {
        p_project_id: string
        p_work_completed: string
        p_next_workday_plan: string
        p_materials_needed: string | null
        p_no_materials_needed: boolean
        p_tools_needed: string | null
        p_no_tools_needed: boolean
        p_issues_notes: string | null
        p_no_issues: boolean
        p_project_note_id: string | null
        p_internal_project_note_id?: string | null
        p_work_date: string
      } = {
        p_project_id: input.projectId,
        p_work_completed: input.workCompleted,
        p_next_workday_plan: input.nextWorkdayPlan,
        p_materials_needed: input.materialsNeeded ?? null,
        p_no_materials_needed: Boolean(input.noMaterialsNeeded),
        p_tools_needed: input.toolsNeeded ?? null,
        p_no_tools_needed: Boolean(input.noToolsNeeded),
        p_issues_notes: input.issuesNotes ?? null,
        p_no_issues: Boolean(input.noIssues),
        p_project_note_id: input.projectNoteId ?? null,
        p_work_date: input.workDate ?? easternWorkDateKey(),
      }
      if (input.internalProjectNoteId) {
        payload.p_internal_project_note_id = input.internalProjectNoteId
      }
      const { data, error } = await supabase.rpc('complete_daily_project_closeout', payload)
      if (error) {
        // Pre-migration DBs reject the new arg — retry without linking the prep note.
        if (
          input.internalProjectNoteId &&
          /p_internal_project_note_id|could not find|PGRST202|schema cache/i.test(error.message)
        ) {
          delete payload.p_internal_project_note_id
          const retry = await supabase.rpc('complete_daily_project_closeout', payload)
          if (retry.error) throw retry.error
          return asCloseout(retry.data)
        }
        throw error
      }
      return asCloseout(data)
    },
    onSuccess: (row) => {
      invalidateCloseoutQueries(queryClient, row.project_id, row.work_date)
    },
  })
}

export function useOverrideDailyProjectCloseout() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      projectId,
      reason,
      workDate,
      profileId,
    }: {
      projectId: string
      reason: string
      workDate?: string
      profileId?: string | null
    }) => {
      const { data, error } = await supabase.rpc('override_daily_project_closeout', {
        p_project_id: projectId,
        p_reason: reason,
        p_work_date: workDate ?? easternWorkDateKey(),
        p_profile_id: profileId ?? null,
      })
      if (error) throw error
      return asCloseout(data)
    },
    onSuccess: (row) => {
      invalidateCloseoutQueries(queryClient, row.project_id, row.work_date)
    },
  })
}
