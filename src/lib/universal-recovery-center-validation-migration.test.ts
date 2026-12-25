import { describe, expect, it } from 'vitest'
import followUp from '../../supabase/migrations/20261224030000_universal_recovery_center_validation.sql?raw'
import runtimeFixes from '../../supabase/migrations/20261224040000_universal_recovery_center_runtime_fixes.sql?raw'
import certificationsSource from '../features/data/certifications.ts?raw'
import peopleSource from '../features/data/people.ts?raw'
import recoveryCenterData from '../features/data/recovery-center.ts?raw'
import recoveryPage from '../pages/recovery-center.tsx?raw'

const sql = followUp.toLowerCase()

describe('universal recovery center validation follow-up', () => {
  it('keeps previous certification proofs instead of deleting them', () => {
    expect(sql).toContain('previous certification proof preserved after replacement')
    expect(sql).toContain('superseded_proof')
    expect(sql).not.toContain('delete from public.documents')
    expect(certificationsSource).not.toContain('removeProofFile(previousPath)')
    expect(certificationsSource).toContain("storage.from('documents').remove([path])")
  })

  it('restores profiles without granting login', () => {
    expect(sql).toContain('profiles_restore_does_not_reactivate')
    expect(sql).toContain('is_active = false')
    expect(peopleSource).toContain("action === 'activate' || action === 'approve'")
    expect(peopleSource).not.toContain("action === 'restore' || action === 'activate'")
    expect(peopleSource).toContain('Restore the archived profile before activating the account.')
    expect(recoveryPage).toContain('RESTORE_PROFILE_CONFIRMATION')
  })

  it('closes saved-record delete bypasses at the database', () => {
    expect(sql).toContain('storage_path_is_saved_business_file')
    expect(sql).toContain('incomplete certification create rollback only')
    expect(sql).toContain('this project has protected financial history')
    expect(sql).toContain('from public.payments p where p.project_id = p_project_id')
    expect(sql).toContain('saved records that must go through recovery center')
    expect(sql).toContain('from public.documents d where d.project_id = p_project_id')
  })
})

describe('universal recovery center runtime fixes', () => {
  const sql = runtimeFixes.toLowerCase()

  it('casts enum status values and removes files through the Storage API', () => {
    expect(sql).toContain('v_cert.status::text')
    expect(sql).toContain('v_project.status::text')
    expect(sql).toContain('storage objects must be removed through the storage api, not sql')
    expect(sql).not.toContain('delete from storage.objects')
    expect(recoveryCenterData).toContain('payload.storage_path')
    expect(recoveryCenterData).toContain('supabase.storage.from(bucket).remove')
  })
})
