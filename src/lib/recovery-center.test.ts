import { describe, expect, it } from 'vitest'
import { remainingBalance, sumValidPayments } from '@/lib/project-finance'
import {
  canPermanentlyDeleteRecoveryRecord,
  canRestoreFinancialPayments,
  canViewVoidedPaymentProof,
  evaluatePaymentRestoreEligibility,
  findReplacementPaymentConflicts,
  mergeHistoricalVoidedPayments,
  previousPaymentStatusFromAudit,
  sortRecoveryCenterItemsNewestFirst,
  VOID_PAYMENT_CONFIRMATION,
} from '@/lib/recovery-center'
import type { ProjectPayment } from '@/types/database'

const original = {
  id: 'pay-original',
  label: 'Initial Payment',
  actual_amount: 5000,
  received_on: '2026-11-02',
  method: 'check' as const,
  check_reference: '1044',
  status: 'void' as const,
  created_at: '2026-11-02T12:00:00Z',
  voided_at: '2026-11-03T12:00:00Z',
  stripe_payment_link_url: null,
  proof_storage_path: 'proj/payments/proof.jpg',
}

function payment(overrides: Partial<ProjectPayment> & { id: string }): ProjectPayment {
  return {
    organization_id: 'org',
    project_id: 'proj',
    label: 'Payment',
    stage_key: 'other',
    expected_percent: null,
    expected_amount: 0,
    actual_amount: 0,
    status: 'paid',
    method: 'check',
    received_on: '2026-11-02',
    check_reference: null,
    proof_storage_path: null,
    proof_mime_type: null,
    proof_file_name: null,
    notes: null,
    stripe_payment_link_url: null,
    stripe_payment_link_active: false,
    sort_order: 0,
    created_by: null,
    updated_by: null,
    voided_at: null,
    voided_by: null,
    created_at: '2026-11-02T12:00:00Z',
    updated_at: '2026-11-02T12:00:00Z',
    ...overrides,
  }
}

describe('recovery center payment rules', () => {
  it('keeps the required void confirmation language', () => {
    expect(VOID_PAYMENT_CONFIRMATION).toContain('original record and evidence will be preserved')
  })

  it('lets management view voided proof and blocks clients and workers', () => {
    expect(canViewVoidedPaymentProof('admin')).toBe(true)
    expect(canViewVoidedPaymentProof('project_manager')).toBe(true)
    expect(canViewVoidedPaymentProof('employee')).toBe(false)
    expect(canViewVoidedPaymentProof('client')).toBe(false)
    expect(canViewVoidedPaymentProof('subcontractor')).toBe(false)
  })

  it('allows only admin to restore financial payments', () => {
    expect(canRestoreFinancialPayments('admin')).toBe(true)
    expect(canRestoreFinancialPayments('project_manager')).toBe(false)
  })

  it('excludes voided amounts from received totals', () => {
    const paid = sumValidPayments([
      { expected_amount: 5000, actual_amount: 5000, status: 'paid' },
      { expected_amount: 5000, actual_amount: 5000, status: 'void' },
    ])
    expect(paid).toBe(5000)
    expect(remainingBalance(12000, paid)).toBe(7000)
  })

  it('reads the previous status from audit history instead of assuming received', () => {
    expect(
      previousPaymentStatusFromAudit('pay-original', [
        {
          payment_id: 'pay-original',
          field_name: 'status',
          old_value: 'partial',
          new_value: 'void',
          changed_at: '2026-11-03T12:00:00Z',
        },
      ]),
    ).toBe('partial')
    expect(previousPaymentStatusFromAudit('pay-original', [])).toBeNull()
  })

  it('does not treat similar amounts alone as a replacement conflict', () => {
    const conflicts = findReplacementPaymentConflicts(original, [
      {
        ...original,
        id: 'pay-other',
        status: 'paid',
        check_reference: '2099',
        received_on: '2026-08-01',
        created_at: '2026-08-01T12:00:00Z',
        voided_at: null,
        method: 'other',
      },
    ])
    expect(conflicts).toHaveLength(0)
  })

  it('blocks restore when a possible replacement payment exists', () => {
    const replacement = {
      ...original,
      id: 'pay-replacement',
      status: 'paid' as const,
      created_at: '2026-11-04T12:00:00Z',
      voided_at: null,
    }
    const eligibility = evaluatePaymentRestoreEligibility({
      role: 'admin',
      payment: original,
      previousStatus: 'paid',
      siblingPayments: [replacement],
    })
    expect(eligibility.eligible).toBe(false)
    expect(eligibility.requiresReview).toBe(true)
    expect(eligibility.conflicts[0]?.id).toBe('pay-replacement')
  })

  it('blocks stripe restoration until external status can be verified', () => {
    const eligibility = evaluatePaymentRestoreEligibility({
      role: 'admin',
      payment: { ...original, method: 'stripe', check_reference: null },
      previousStatus: 'paid',
      siblingPayments: [],
    })
    expect(eligibility.eligible).toBe(false)
    expect(eligibility.reason).toMatch(/Stripe/)
  })

  it('requires review when previous status cannot be established', () => {
    const eligibility = evaluatePaymentRestoreEligibility({
      role: 'admin',
      payment: original,
      previousStatus: null,
      siblingPayments: [],
    })
    expect(eligibility.requiresReview).toBe(true)
    expect(eligibility.eligible).toBe(false)
  })

  it('shows historical voided payments even without a registry row', () => {
    const merged = mergeHistoricalVoidedPayments({
      voidedPayments: [payment({ id: 'legacy-void', status: 'void', actual_amount: 2500 })],
      registry: [],
    })
    expect(merged).toHaveLength(1)
    expect(merged[0]?.historicalWithoutRegistry).toBe(true)
  })

  it('lists the newest Recovery Center activity first', () => {
    const ordered = sortRecoveryCenterItemsNewestFirst([
      { id: 'old-payment', removedAt: '2026-12-07T12:00:00Z', registry: null },
      { id: 'new-document', removedAt: '2026-12-24T22:30:00Z', registry: null },
      { id: 'mid-receipt', removedAt: '2026-12-16T12:00:00Z', registry: null },
    ])
    expect(ordered.map((item) => item.id)).toEqual(['new-document', 'mid-receipt', 'old-payment'])
  })

  it('never allows permanent deletion of protected payment records', () => {
    expect(
      canPermanentlyDeleteRecoveryRecord({
        recordType: 'project_payment',
        protectionClassification: 'protected_financial',
        paymentStatus: 'void',
      }),
    ).toBe(false)
  })

  it('allows permanent deletion only for eligible standard records', () => {
    expect(
      canPermanentlyDeleteRecoveryRecord({
        recordType: 'project_photo',
        protectionClassification: 'standard',
        recoveryStatus: 'recoverable',
      }),
    ).toBe(true)
    expect(
      canPermanentlyDeleteRecoveryRecord({
        recordType: 'document',
        protectionClassification: 'protected_contract',
        recoveryStatus: 'recoverable',
      }),
    ).toBe(false)
  })
})
