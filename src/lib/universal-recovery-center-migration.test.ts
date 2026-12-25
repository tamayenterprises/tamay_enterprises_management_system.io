import { describe, expect, it } from 'vitest'
import phase1 from '../../supabase/migrations/20261224010000_recovery_center_phase1.sql?raw'
import universal from '../../supabase/migrations/20261224020000_universal_recovery_center.sql?raw'
import documentsSource from '../features/data/documents.ts?raw'
import certificationsSource from '../features/data/certifications.ts?raw'

const sql = universal.toLowerCase()

describe('universal recovery center migration', () => {
  it('extends the existing registry instead of creating a second recovery table', () => {
    expect(phase1.toLowerCase()).toContain('create table if not exists public.recovery_registry')
    expect(sql).toContain('alter table public.recovery_registry')
    expect(sql).not.toContain('create table if not exists public.recovery_registry')
    expect(sql).toContain("'document'")
    expect(sql).toContain("'project_photo'")
    expect(sql).toContain("'work_order_file'")
    expect(sql).toContain('permanently_deleted')
  })

  it('keeps writes behind authorized handlers and blocks direct recoverable deletes', () => {
    expect(sql).toContain('create or replace function public.recover_record')
    expect(sql).toContain('create or replace function public.restore_recovery_record')
    expect(sql).toContain('create or replace function public.permanently_delete_recovery_record')
    expect(sql).toContain('this record must be moved to recovery center instead of deleted')
    expect(sql).toContain('protected records cannot be permanently deleted')
    expect(sql).toContain('v_cert.status::text')
    expect(sql).toContain('storage objects must be removed through the storage api, not sql')
    expect(sql).not.toContain('delete from storage.objects')
    expect(sql).not.toContain('grant insert, update, delete on public.recovery_registry')
  })

  it('preserves payment recovery and registers historical archives without restoring them', () => {
    expect(sql).toContain('register_historical_recovery_records')
    expect(sql).toContain('register_historical_voided_payments')
    expect(sql).not.toContain('update public.project_payments')
    expect(sql).not.toContain('set actual_amount')
    expect(documentsSource).toContain("rpc('recover_record'")
    expect(certificationsSource).toContain("rpc('remove_certification'")
    expect(certificationsSource).not.toContain('removeProofFile(proofPath)')
    expect(certificationsSource).not.toContain('removeProofFile(previousPath)')
  })
})
