import { describe, expect, it } from 'vitest'
import financeHooks from './finance-hooks.ts?raw'

describe('payment proof viewing', () => {
  it('does not reject authorized viewing solely because a payment is void', () => {
    const start = financeHooks.indexOf('export async function loadPaymentProofForViewing')
    const end = financeHooks.indexOf('export async function loadReceiptProofForViewing')
    const fn = financeHooks.slice(start, end)
    expect(fn).toContain('if (!payment?.proof_storage_path)')
    expect(fn).not.toContain("payment.status === 'void'")
  })
})
