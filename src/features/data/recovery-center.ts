import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/auth-hooks'
import {
  findReplacementPaymentConflicts,
  previousPaymentStatusFromAudit,
  recoveryDepartmentForRecord,
  sortRecoveryCenterItemsNewestFirst,
} from '@/lib/recovery-center'
import type { RecoveryRegistryRow } from '@/types/database'
import { supabase } from '@/lib/supabase'
import type {
  DirectoryProfile,
  DocumentRecord,
  NearbySavedPlace,
  Profile,
  Project,
  ProjectFinancialAudit,
  ProjectMaterialFinish,
  ProjectPayment,
  ProjectReceipt,
} from '@/types/database'
import { PROFILE_DIRECTORY_COLUMNS } from '@/lib/profile-fields'

export type RecoveryCenterItem = {
  id: string
  recordType: string
  department: string
  title: string
  project: Pick<Project, 'id' | 'name'> | null
  registry: RecoveryRegistryRow | null
  historicalWithoutRegistry: boolean
  removedAt: string | null
  removedBy: string | null
  removedByName: string | null
  removalReason: string | null
  protection: string
  recoveryStatus: string
  originalLocation: string | null
  payment?: ProjectPayment
  receipt?: ProjectReceipt
  previousStatus: string | null
  conflicts: ReturnType<typeof findReplacementPaymentConflicts>
  audit: ProjectFinancialAudit[]
}

async function loadDirectoryNames(ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))]
  if (unique.length === 0) return new Map<string, string>()
  const { data, error } = await supabase
    .from('profiles')
    .select(PROFILE_DIRECTORY_COLUMNS)
    .in('id', unique)
  if (error) throw error
  return new Map(
    ((data ?? []) as DirectoryProfile[]).map((profile) => [
      profile.id,
      `${profile.first_name} ${profile.last_name}`.trim(),
    ]),
  )
}

function itemFromRegistry(
  row: RecoveryRegistryRow,
  projects: Map<string, Pick<Project, 'id' | 'name'>>,
  names: Map<string, string>,
): RecoveryCenterItem {
  return {
    id: row.id,
    recordType: row.record_type,
    department: recoveryDepartmentForRecord(row.record_type, row.department),
    title: row.display_title || String(row.metadata?.label ?? recoveryFallbackTitle(row)),
    project: row.project_id ? (projects.get(row.project_id) ?? null) : null,
    registry: row,
    historicalWithoutRegistry: Boolean(row.metadata?.historical),
    removedAt: row.removed_at,
    removedBy: row.removed_by,
    removedByName: names.get(row.removed_by ?? '') ?? null,
    removalReason: row.removal_reason,
    protection: row.protection_classification,
    recoveryStatus: row.recovery_status,
    originalLocation: row.original_location ?? null,
    previousStatus: row.previous_status,
    conflicts: [],
    audit: [],
  }
}

function recoveryFallbackTitle(row: RecoveryRegistryRow) {
  return row.record_type.replaceAll('_', ' ')
}

export function useRecoveryCenterItems() {
  const { profile } = useAuth()
  return useQuery({
    queryKey: ['recovery-center', profile?.organization_id],
    enabled: Boolean(profile?.organization_id) && (profile?.role === 'admin' || profile?.role === 'project_manager'),
    queryFn: async () => {
      const [paymentsResult, receiptsResult, registryResult, projectsResult, profilesResult, materialsResult, nearbyResult] = await Promise.all([
        supabase.from('project_payments').select('*').eq('status', 'void').order('voided_at', { ascending: false }),
        supabase.from('project_receipts').select('*').eq('status', 'void').order('voided_at', { ascending: false }),
        supabase.from('recovery_registry').select('*').order('removed_at', { ascending: false }),
        supabase.from('projects').select('id, name, archived_at, status'),
        supabase.from('profiles').select('id, first_name, last_name, role, archived_at').not('archived_at', 'is', null),
        supabase.from('project_material_finishes').select('id, project_id, room_location, product_name, archived_at').not('archived_at', 'is', null),
        supabase.from('nearby_saved_places').select('id, business_name, archived_at').not('archived_at', 'is', null),
      ])
      if (paymentsResult.error) throw paymentsResult.error
      if (receiptsResult.error) throw receiptsResult.error
      if (registryResult.error && !/recovery_registry|schema cache|does not exist/i.test(registryResult.error.message)) {
        throw registryResult.error
      }
      if (projectsResult.error) throw projectsResult.error
      if (profilesResult.error && !/archived_at|schema cache/i.test(profilesResult.error.message)) throw profilesResult.error
      if (materialsResult.error && !/project_material_finishes|schema cache|does not exist/i.test(materialsResult.error.message)) {
        throw materialsResult.error
      }
      if (nearbyResult.error && !/nearby_saved_places|schema cache|does not exist/i.test(nearbyResult.error.message)) {
        throw nearbyResult.error
      }

      const voidedPayments = (paymentsResult.data ?? []) as ProjectPayment[]
      const voidedReceipts = (receiptsResult.data ?? []) as ProjectReceipt[]
      const registry = (registryResult.data ?? []) as RecoveryRegistryRow[]
      const projectRows = (projectsResult.data ?? []) as Array<Pick<Project, 'id' | 'name' | 'archived_at' | 'status'>>
      const projects = new Map(projectRows.map((row) => [row.id, { id: row.id, name: row.name }]))

      const names = await loadDirectoryNames([
        ...voidedPayments.map((row) => row.voided_by ?? ''),
        ...voidedReceipts.map((row) => row.voided_by ?? ''),
        ...registry.map((row) => row.removed_by ?? ''),
        ...registry.map((row) => row.restored_by ?? ''),
        ...registry.map((row) => row.permanently_deleted_by ?? ''),
      ])

      const registryByKey = new Map(registry.map((row) => [`${row.record_type}:${row.original_record_id}`, row]))
      const pending: RecoveryCenterItem[] = []
      const restored: RecoveryCenterItem[] = []
      const deleted: RecoveryCenterItem[] = []

      const projectIds = [...new Set(voidedPayments.map((row) => row.project_id))]
      let siblings: ProjectPayment[] = []
      if (projectIds.length > 0) {
        const siblingResult = await supabase.from('project_payments').select('*').in('project_id', projectIds)
        if (siblingResult.error) throw siblingResult.error
        siblings = (siblingResult.data ?? []) as ProjectPayment[]
      }

      const paymentIds = voidedPayments.map((row) => row.id)
      let audit: ProjectFinancialAudit[] = []
      if (paymentIds.length > 0) {
        const auditResult = await supabase
          .from('project_payment_audit')
          .select('*')
          .in('payment_id', paymentIds)
          .order('changed_at', { ascending: false })
        if (auditResult.error) throw auditResult.error
        audit = (auditResult.data ?? []) as ProjectFinancialAudit[]
      }

      for (const payment of voidedPayments) {
        const row = registryByKey.get(`project_payment:${payment.id}`) ?? null
        const paymentAudit = audit.filter((item) => item.payment_id === payment.id)
        const previousStatus = row?.previous_status ?? previousPaymentStatusFromAudit(payment.id, paymentAudit)
        pending.push({
          id: row?.id ?? `payment:${payment.id}`,
          recordType: 'project_payment',
          department: 'project_finance',
          title: payment.label,
          project: projects.get(payment.project_id) ?? null,
          registry: row,
          historicalWithoutRegistry: !row,
          removedAt: payment.voided_at ?? row?.removed_at ?? null,
          removedBy: payment.voided_by ?? row?.removed_by ?? null,
          removedByName: names.get(payment.voided_by ?? row?.removed_by ?? '') ?? null,
          removalReason: payment.void_reason ?? row?.removal_reason ?? null,
          protection: 'protected_financial',
          recoveryStatus: row?.recovery_status ?? 'recoverable',
          originalLocation: 'Project finances',
          payment,
          previousStatus,
          conflicts: findReplacementPaymentConflicts(
            payment,
            siblings.filter((item) => item.project_id === payment.project_id),
          ),
          audit: paymentAudit,
        })
      }

      for (const receipt of voidedReceipts) {
        const row = registryByKey.get(`project_receipt:${receipt.id}`) ?? null
        pending.push({
          id: row?.id ?? `receipt:${receipt.id}`,
          recordType: 'project_receipt',
          department: 'project_finance',
          title: receipt.receipt_number || 'Receipt',
          project: projects.get(receipt.project_id) ?? null,
          registry: row,
          historicalWithoutRegistry: !row,
          removedAt: receipt.voided_at ?? row?.removed_at ?? null,
          removedBy: receipt.voided_by ?? row?.removed_by ?? null,
          removedByName: names.get(receipt.voided_by ?? row?.removed_by ?? '') ?? null,
          removalReason: row?.removal_reason ?? null,
          protection: 'protected_financial',
          recoveryStatus: row?.recovery_status ?? 'recoverable',
          originalLocation: 'Project receipts',
          receipt,
          previousStatus: row?.previous_status ?? 'active',
          conflicts: [],
          audit: [],
        })
      }

      for (const project of projectRows.filter((row) => row.archived_at)) {
        const row = registryByKey.get(`project:${project.id}`) ?? null
        if (pending.some((item) => item.recordType === 'project' && item.registry?.original_record_id === project.id)) continue
        pending.push({
          id: row?.id ?? `project:${project.id}`,
          recordType: 'project',
          department: 'project_management',
          title: project.name,
          project: { id: project.id, name: project.name },
          registry: row,
          historicalWithoutRegistry: !row,
          removedAt: project.archived_at ?? row?.removed_at ?? null,
          removedBy: row?.removed_by ?? null,
          removedByName: names.get(row?.removed_by ?? '') ?? null,
          removalReason: row?.removal_reason ?? 'Project archived',
          protection: 'protected_historical',
          recoveryStatus: 'recoverable',
          originalLocation: 'Projects',
          previousStatus: project.status,
          conflicts: [],
          audit: [],
        })
      }

      for (const person of (profilesResult.data ?? []) as Array<Pick<Profile, 'id' | 'first_name' | 'last_name' | 'role' | 'archived_at'>>) {
        const row = registryByKey.get(`profile:${person.id}`) ?? null
        if (pending.some((item) => item.recordType === 'profile' && (item.registry?.original_record_id === person.id || item.id === `profile:${person.id}`))) continue
        pending.push({
          id: row?.id ?? `profile:${person.id}`,
          recordType: 'profile',
          department: person.role === 'client' ? 'client_portal' : person.role === 'subcontractor' ? 'subcontractors' : 'workforce',
          title: `${person.first_name} ${person.last_name}`.trim() || 'Archived profile',
          project: null,
          registry: row,
          historicalWithoutRegistry: !row,
          removedAt: person.archived_at,
          removedBy: row?.removed_by ?? null,
          removedByName: names.get(row?.removed_by ?? '') ?? null,
          removalReason: row?.removal_reason ?? 'Profile archived',
          protection: 'protected_historical',
          recoveryStatus: 'recoverable',
          originalLocation: 'People',
          previousStatus: person.role,
          conflicts: [],
          audit: [],
        })
      }

      for (const finish of (materialsResult.data ?? []) as Array<Pick<ProjectMaterialFinish, 'id' | 'project_id' | 'room_location' | 'product_name' | 'archived_at'>>) {
        const row = registryByKey.get(`material_finish:${finish.id}`) ?? null
        if (pending.some((item) => item.recordType === 'material_finish' && (item.registry?.original_record_id === finish.id || item.id === `material_finish:${finish.id}`))) continue
        pending.push({
          id: row?.id ?? `material_finish:${finish.id}`,
          recordType: 'material_finish',
          department: 'project_management',
          title: finish.product_name || finish.room_location,
          project: projects.get(finish.project_id) ?? null,
          registry: row,
          historicalWithoutRegistry: !row,
          removedAt: finish.archived_at,
          removedBy: row?.removed_by ?? null,
          removedByName: names.get(row?.removed_by ?? '') ?? null,
          removalReason: row?.removal_reason ?? 'Material record archived',
          protection: 'standard',
          recoveryStatus: 'recoverable',
          originalLocation: 'Materials & Finishes',
          previousStatus: null,
          conflicts: [],
          audit: [],
        })
      }

      for (const place of (nearbyResult.data ?? []) as Array<Pick<NearbySavedPlace, 'id' | 'business_name' | 'archived_at'>>) {
        const row = registryByKey.get(`nearby_saved_place:${place.id}`) ?? null
        if (pending.some((item) => item.recordType === 'nearby_saved_place' && (item.registry?.original_record_id === place.id || item.id === `nearby_saved_place:${place.id}`))) continue
        pending.push({
          id: row?.id ?? `nearby:${place.id}`,
          recordType: 'nearby_saved_place',
          department: 'nearby_finder',
          title: place.business_name,
          project: null,
          registry: row,
          historicalWithoutRegistry: !row,
          removedAt: place.archived_at,
          removedBy: row?.removed_by ?? null,
          removedByName: names.get(row?.removed_by ?? '') ?? null,
          removalReason: row?.removal_reason ?? 'Nearby place archived',
          protection: 'standard',
          recoveryStatus: 'recoverable',
          originalLocation: 'Nearby Finder',
          previousStatus: null,
          conflicts: [],
          audit: [],
        })
      }

      for (const row of registry) {
        if (
          row.record_type === 'project_payment' ||
          row.record_type === 'project_receipt' ||
          row.record_type === 'project' ||
          row.record_type === 'profile' ||
          row.record_type === 'material_finish' ||
          row.record_type === 'nearby_saved_place'
        ) {
          if (row.recovery_status === 'recoverable' || row.recovery_status === 'blocked_review') continue
        }
        const item = itemFromRegistry(row, projects, names)
        if (row.recovery_status === 'restored') restored.push(item)
        else if (row.recovery_status === 'permanently_deleted') deleted.push(item)
        else pending.push(item)
      }

      return {
        pending: sortRecoveryCenterItemsNewestFirst(pending),
        restored: sortRecoveryCenterItemsNewestFirst(restored),
        deleted: sortRecoveryCenterItemsNewestFirst(deleted),
        names,
      }
    },
  })
}

export function useInspectRecoveryRecord(registryId?: string | null) {
  return useQuery({
    queryKey: ['recovery-center-inspect', registryId],
    enabled: Boolean(registryId) && !String(registryId).includes(':'),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('inspect_recovery_record', { p_registry_id: registryId! })
      if (error) throw error
      return data as { registry: RecoveryRegistryRow; original: Record<string, unknown>; original_missing: boolean }
    },
  })
}

export function useRestoreProjectPayment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { paymentId: string; confirmDuplicateId?: string | null; note?: string | null }) => {
      const { data, error } = await supabase.rpc('restore_project_payment', {
        p_payment_id: input.paymentId,
        p_confirm_duplicate_id: input.confirmDuplicateId ?? null,
        p_note: input.note ?? null,
      })
      if (error) throw error
      return data as ProjectPayment
    },
    onSuccess: (payment) => {
      void queryClient.invalidateQueries({ queryKey: ['recovery-center'] })
      void queryClient.invalidateQueries({ queryKey: ['project-payments', payment.project_id] })
      void queryClient.invalidateQueries({ queryKey: ['project-financial-audit', payment.project_id] })
    },
  })
}

export function useRestoreRecoveryRecord() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { registryId: string; note?: string | null }) => {
      const { data, error } = await supabase.rpc('restore_recovery_record', {
        p_registry_id: input.registryId,
        p_note: input.note ?? null,
      })
      if (error) throw error
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['recovery-center'] })
      void queryClient.invalidateQueries({ queryKey: ['documents'] })
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
      void queryClient.invalidateQueries({ queryKey: ['certifications'] })
      void queryClient.invalidateQueries({ queryKey: ['work-orders-v2'] })
    },
  })
}

export function usePermanentlyDeleteRecoveryRecord() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { registryId: string; reason: string }) => {
      const { data, error } = await supabase.rpc('permanently_delete_recovery_record', {
        p_registry_id: input.registryId,
        p_reason: input.reason,
      })
      if (error) throw error
      const payload = (data ?? {}) as {
        storage_path?: string | null
        storage_bucket?: string | null
      }
      if (payload.storage_path) {
        const buckets = payload.storage_bucket
          ? [payload.storage_bucket]
          : ['documents', 'project-files', 'work-order-files']
        for (const bucket of buckets) {
          const { error: storageError } = await supabase.storage.from(bucket).remove([payload.storage_path])
          if (storageError) throw storageError
        }
      }
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['recovery-center'] })
    },
  })
}

export function useRegisterHistoricalRecoveryRecords() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('register_historical_recovery_records')
      if (error) throw error
      return data as number
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['recovery-center'] })
    },
  })
}

export function useSetRecoveryAdministratorAccess() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { profileId: string; canRestore: boolean; canPermanentDelete: boolean }) => {
      const { data, error } = await supabase.rpc('set_recovery_administrator_access', {
        p_profile_id: input.profileId,
        p_can_restore: input.canRestore,
        p_can_permanent_delete: input.canPermanentDelete,
      })
      if (error) throw error
      return data as Profile
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['profiles'] })
    },
  })
}

export function useClientVoidedPaymentSummaries(projectId?: string, enabled = true) {
  return useQuery({
    queryKey: ['client-voided-payment-summaries', projectId],
    enabled: Boolean(projectId) && enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_client_voided_payment_summaries', {
        p_project_id: projectId!,
      })
      if (error) {
        if (/list_client_voided_payment_summaries|schema cache|does not exist|PGRST202/i.test(error.message)) {
          return []
        }
        throw error
      }
      return (data ?? []) as Array<{
        id: string
        label: string
        expected_amount: number | string
        actual_amount: number | string
        received_on: string | null
        status: string
        method: string | null
      }>
    },
  })
}

export async function recoverSavedRecord(recordType: string, recordId: string, reason?: string | null) {
  const { data, error } = await supabase.rpc('recover_record', {
    p_record_type: recordType,
    p_record_id: recordId,
    p_reason: reason ?? null,
  })
  if (error) throw error
  return data
}

export type RecoveryInspectDocument = Pick<DocumentRecord, 'id' | 'name' | 'storage_path' | 'mime_type' | 'category'>
export type RecoveryInspectNearby = Pick<NearbySavedPlace, 'id' | 'business_name'>
export type RecoveryInspectMaterial = Pick<ProjectMaterialFinish, 'id' | 'room_location' | 'product_name'>
