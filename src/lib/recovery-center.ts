/** Pure Recovery Center helpers. Database RPCs remain the source of truth. */

import { toMoneyNumber } from '@/lib/project-finance'
import type { Profile, ProjectFinancialAudit, ProjectPayment, RecoveryRegistryRow, UserRole } from '@/types/database'

export const VOID_PAYMENT_CONFIRMATION =
  'This transaction will no longer affect the project balance. Its original record and evidence will be preserved.'

export const RESTORE_PAYMENT_CONFIRMATION =
  'Restoring this payment will return the original payment record to the project balance. The original amount, date, and supporting evidence stay the same.'

export const REMOVE_TO_RECOVERY_CONFIRMATION =
  'This record will be moved to Recovery Center and can be restored by authorized management.'

export const RESTORE_RECORD_CONFIRMATION =
  'This record will return to its appropriate original location.'

export const RESTORE_PROFILE_CONFIRMATION =
  'This restores the archived profile and related documentation. Login access is not restored until the account is activated separately.'

export const PERMANENT_DELETE_CONFIRMATION =
  'This record will be permanently deleted. This action cannot be undone.'

export const SUPPORTED_RECOVERY_RECORD_TYPES = [
  'project_payment',
  'project_receipt',
  'document',
  'project_photo',
  'client_document',
  'client_photo',
  'certification',
  'material_finish',
  'material_finish_photo',
  'project',
  'profile',
  'nearby_saved_place',
  'work_schedule_entry',
  'work_order_file',
  'subcontractor_requirement',
] as const
export type RecoveryRecordType = (typeof SUPPORTED_RECOVERY_RECORD_TYPES)[number]

export const RECOVERY_DEPARTMENTS = [
  'project_management',
  'project_finance',
  'workforce',
  'subcontractors',
  'client_portal',
  'company_operations',
  'nearby_finder',
] as const

export type RecoveryStatus = 'recoverable' | 'restored' | 'blocked_review' | 'permanently_deleted'
export type ProtectionClassification =
  | 'protected_financial'
  | 'protected_historical'
  | 'protected_contract'
  | 'standard'

export type { RecoveryRegistryRow }

export type RecoveryPaymentCandidate = Pick<
  ProjectPayment,
  | 'id'
  | 'label'
  | 'actual_amount'
  | 'received_on'
  | 'method'
  | 'check_reference'
  | 'status'
  | 'created_at'
  | 'voided_at'
  | 'stripe_payment_link_url'
  | 'proof_storage_path'
>

export type ReplacementConflict = RecoveryPaymentCandidate & { conflict_reason: string }

export function canAccessRecoveryCenter(role?: UserRole | null) {
  return role === 'admin' || role === 'project_manager'
}

export function canRestoreFinancialPayments(role?: UserRole | null) {
  return role === 'admin'
}

export function canRestoreRecoveryRecord(
  profile: Pick<Profile, 'role' | 'recovery_can_restore'> | { role?: UserRole | null; recovery_can_restore?: boolean | null } | null | undefined,
  recordType: string,
) {
  if (!canAccessRecoveryCenter(profile?.role)) return false
  if (profile?.role === 'admin') return true
  if (recordType === 'project_payment' || recordType === 'project_receipt') return false
  return Boolean(profile?.recovery_can_restore)
}

export function canPermanentlyDeleteAsAdministrator(
  profile: Pick<Profile, 'role' | 'recovery_can_permanent_delete'> | { role?: UserRole | null; recovery_can_permanent_delete?: boolean | null } | null | undefined,
) {
  if (profile?.role === 'admin') return true
  return profile?.role === 'project_manager' && Boolean(profile.recovery_can_permanent_delete)
}

export function canViewVoidedPaymentProof(role?: UserRole | null) {
  return role === 'admin' || role === 'project_manager'
}

export function isProtectedRecoveryRecord(classification?: string | null) {
  return (
    classification === 'protected_financial' ||
    classification === 'protected_historical' ||
    classification === 'protected_contract'
  )
}

export function canPermanentlyDeleteRecoveryRecord(input: {
  recordType: string
  protectionClassification?: string | null
  paymentStatus?: string | null
  recoveryStatus?: string | null
}) {
  if (input.recoveryStatus === 'permanently_deleted' || input.recoveryStatus === 'restored') return false
  if (input.recordType === 'project_payment' || input.recordType === 'project_receipt') return false
  if (input.recordType === 'certification' || input.recordType === 'profile' || input.recordType === 'project') {
    return false
  }
  if (isProtectedRecoveryRecord(input.protectionClassification)) return false
  if (input.paymentStatus === 'void' || input.paymentStatus === 'paid' || input.paymentStatus === 'partial') {
    return false
  }
  return [
    'document',
    'project_photo',
    'client_document',
    'client_photo',
    'material_finish',
    'material_finish_photo',
    'nearby_saved_place',
    'work_schedule_entry',
    'work_order_file',
    'subcontractor_requirement',
  ].includes(input.recordType)
}

export function previousPaymentStatusFromAudit(
  paymentId: string,
  audit: Array<Pick<ProjectFinancialAudit, 'payment_id' | 'field_name' | 'old_value' | 'new_value' | 'changed_at'>>,
) {
  const matches = audit
    .filter(
      (row) =>
        row.payment_id === paymentId &&
        row.field_name === 'status' &&
        row.new_value === 'void' &&
        (row.old_value === 'due' || row.old_value === 'partial' || row.old_value === 'paid'),
    )
    .sort((a, b) => String(b.changed_at).localeCompare(String(a.changed_at)))
  return matches[0]?.old_value ?? null
}

function daysBetween(left?: string | null, right?: string | null) {
  if (!left || !right) return null
  const a = Date.parse(`${left}T00:00:00Z`)
  const b = Date.parse(`${right}T00:00:00Z`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return Math.abs(a - b) / 86_400_000
}

function sameReference(left?: string | null, right?: string | null) {
  const a = left?.trim().toLowerCase()
  const b = right?.trim().toLowerCase()
  return Boolean(a && b && a === b)
}

export function findReplacementPaymentConflicts(
  original: RecoveryPaymentCandidate,
  candidates: RecoveryPaymentCandidate[],
): ReplacementConflict[] {
  const originalAmount = toMoneyNumber(original.actual_amount)
  return candidates.flatMap((candidate) => {
    if (candidate.id === original.id || candidate.status === 'void') return []
    const amount = toMoneyNumber(candidate.actual_amount)
    const sameAmount = amount === originalAmount
    const nearbyDays = daysBetween(candidate.received_on, original.received_on)
    let reason: string | null = null

    if (sameReference(original.check_reference, candidate.check_reference)) {
      reason = 'Matching payment reference'
    } else if (sameAmount && candidate.received_on && original.received_on && candidate.received_on === original.received_on) {
      reason = 'Same amount and received date'
    } else if (
      sameAmount &&
      candidate.method === original.method &&
      nearbyDays != null &&
      nearbyDays <= 14
    ) {
      reason = 'Same amount, method, and nearby received date'
    } else if (
      sameAmount &&
      original.voided_at &&
      candidate.created_at &&
      candidate.created_at >= original.voided_at &&
      (candidate.method === original.method || candidate.received_on === original.received_on)
    ) {
      reason = 'Possible replacement recorded after this payment was voided'
    }

    return reason ? [{ ...candidate, conflict_reason: reason }] : []
  })
}

export function similarAmountOnlyIsNotConflict(
  original: RecoveryPaymentCandidate,
  candidate: RecoveryPaymentCandidate,
) {
  return findReplacementPaymentConflicts(original, [candidate]).length === 0
}

export function externalPaymentRestoreBlockReason(payment: Pick<ProjectPayment, 'method' | 'stripe_payment_link_url'>) {
  if (payment.method === 'stripe' || Boolean(payment.stripe_payment_link_url?.trim())) {
    return 'Stripe refund, reversal, or dispute status cannot be verified in Phase 1. Restoration is blocked pending administrative review.'
  }
  return null
}

export type RestoreEligibility = {
  eligible: boolean
  requiresReview: boolean
  reason: string
  previousStatus: string | null
  conflicts: ReplacementConflict[]
}

export function evaluatePaymentRestoreEligibility(input: {
  role?: UserRole | null
  payment: RecoveryPaymentCandidate & { method?: ProjectPayment['method']; stripe_payment_link_url?: string | null }
  previousStatus: string | null
  siblingPayments: RecoveryPaymentCandidate[]
}): RestoreEligibility {
  if (!canRestoreFinancialPayments(input.role)) {
    return {
      eligible: false,
      requiresReview: false,
      reason: 'Only an admin can restore financial payments.',
      previousStatus: input.previousStatus,
      conflicts: [],
    }
  }
  if (input.payment.status !== 'void') {
    return {
      eligible: false,
      requiresReview: false,
      reason: 'This payment is not currently voided.',
      previousStatus: input.previousStatus,
      conflicts: [],
    }
  }
  if (!input.previousStatus) {
    return {
      eligible: false,
      requiresReview: true,
      reason: 'Original payment status could not be established. Administrative review is required.',
      previousStatus: null,
      conflicts: [],
    }
  }
  const external = externalPaymentRestoreBlockReason(input.payment)
  if (external) {
    return {
      eligible: false,
      requiresReview: true,
      reason: external,
      previousStatus: input.previousStatus,
      conflicts: [],
    }
  }
  const conflicts = findReplacementPaymentConflicts(input.payment, input.siblingPayments)
  if (conflicts.length > 0) {
    return {
      eligible: false,
      requiresReview: true,
      reason: 'Possible replacement payment requires administrative review before restoration.',
      previousStatus: input.previousStatus,
      conflicts,
    }
  }
  return {
    eligible: true,
    requiresReview: false,
    reason: 'Eligible to restore the original payment record.',
    previousStatus: input.previousStatus,
    conflicts: [],
  }
}

export function mergeHistoricalVoidedPayments(input: {
  voidedPayments: ProjectPayment[]
  registry: RecoveryRegistryRow[]
}) {
  const byRecord = new Map(input.registry.map((row) => [`${row.record_type}:${row.original_record_id}`, row]))
  return input.voidedPayments.map((payment) => {
    const existing = byRecord.get(`project_payment:${payment.id}`)
    return {
      payment,
      registry: existing ?? null,
      historicalWithoutRegistry: !existing,
    }
  })
}

export function recoveryRecordTypeLabel(recordType: string) {
  const labels: Record<string, string> = {
    project_payment: 'Project payment',
    project_receipt: 'Receipt',
    document: 'Document',
    project_photo: 'Project photo',
    client_document: 'Client document',
    client_photo: 'Client photo',
    certification: 'Certification',
    material_finish: 'Material / finish',
    material_finish_photo: 'Material photo',
    project: 'Project',
    profile: 'Profile',
    nearby_saved_place: 'Nearby place',
    work_schedule_entry: 'Schedule entry',
    work_order_file: 'Work order file',
    subcontractor_requirement: 'Subcontractor requirement',
  }
  return labels[recordType] ?? recordType
}

export function recoveryDepartmentLabel(department?: string | null) {
  const labels: Record<string, string> = {
    project_management: 'Project Management',
    project_finance: 'Financial Management',
    workforce: 'Workforce',
    subcontractors: 'Subcontractors',
    client_portal: 'Client Portal',
    company_operations: 'Company Operations',
    nearby_finder: 'Nearby Finder',
  }
  return department ? (labels[department] ?? department) : 'Unassigned'
}

export function recoveryActivityTimestamp(item: {
  removedAt?: string | null
  registry?: {
    restored_at?: string | null
    permanently_deleted_at?: string | null
    recovery_status?: string | null
  } | null
}) {
  if (item.registry?.recovery_status === 'permanently_deleted' && item.registry.permanently_deleted_at) {
    return item.registry.permanently_deleted_at
  }
  if (item.registry?.recovery_status === 'restored' && item.registry.restored_at) {
    return item.registry.restored_at
  }
  return item.removedAt ?? null
}

export function sortRecoveryCenterItemsNewestFirst<T extends {
  removedAt?: string | null
  registry?: {
    restored_at?: string | null
    permanently_deleted_at?: string | null
    recovery_status?: string | null
  } | null
}>(items: T[]) {
  return [...items].sort((left, right) => {
    const leftTime = Date.parse(recoveryActivityTimestamp(left) ?? '')
    const rightTime = Date.parse(recoveryActivityTimestamp(right) ?? '')
    const leftMs = Number.isFinite(leftTime) ? leftTime : 0
    const rightMs = Number.isFinite(rightTime) ? rightTime : 0
    return rightMs - leftMs
  })
}

export function recoveryDepartmentForRecord(recordType: string, fallback?: string | null) {
  if (fallback) return fallback
  if (recordType === 'project_payment' || recordType === 'project_receipt') return 'project_finance'
  if (recordType === 'certification' || recordType === 'profile') return 'workforce'
  if (recordType === 'nearby_saved_place') return 'nearby_finder'
  if (recordType.startsWith('client_')) return 'client_portal'
  if (recordType === 'work_order_file' || recordType === 'subcontractor_requirement') return 'subcontractors'
  return 'project_management'
}
