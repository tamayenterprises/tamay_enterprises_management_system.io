import { describe, expect, it } from 'vitest'
import migrationSql from '../../supabase/migrations/20261224010000_recovery_center_phase1.sql?raw'

const sql = migrationSql.toLowerCase()

describe('recovery center phase 1 migration', () => {
  it('adds the thin registry and void reason without rewriting balances', () => {
    expect(sql).toContain('create table if not exists public.recovery_registry')
    expect(sql).toContain('add column if not exists void_reason')
    expect(sql).toContain('unique (organization_id, record_type, original_record_id)')
    expect(sql).not.toContain('update public.projects')
    expect(sql).not.toContain('set actual_amount')
  })

  it('keeps writes behind authorized functions', () => {
    expect(sql).toContain('create or replace function public.void_project_payment')
    expect(sql).toContain('create or replace function public.restore_project_payment')
    expect(sql).toContain('only an admin can restore financial payments')
    expect(sql).toContain('a void reason is required')
    expect(sql).toContain('pg_advisory_xact_lock')
    expect(sql).toContain('grant select on public.recovery_registry to authenticated')
    expect(sql).not.toContain('grant insert, update, delete on public.recovery_registry')
  })

  it('protects payment rows and supports historical registration without restoring', () => {
    expect(sql).toContain('prevent_protected_project_payment_delete')
    expect(sql).toContain('protected payment records cannot be permanently deleted')
    expect(sql).toContain('register_historical_voided_payments')
    expect(sql).toContain('list_client_voided_payment_summaries')
    expect(sql).toContain("'recovery-center'")
  })
})
