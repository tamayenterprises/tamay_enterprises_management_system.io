-- TAMAY MANAGEMENT — Universal Recovery Center validation follow-up installed check (READ-ONLY).

with checks as (
  select 1 as n, 'storage_path_is_saved_business_file exists' as check_name,
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'storage_path_is_saved_business_file'
    ) as ok
  union all select 2, 'profiles_restore_does_not_reactivate exists',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'profiles_restore_does_not_reactivate'
    )
  union all select 3, 'set_certification_proof preserves previous proofs',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'set_certification_proof'
        and pg_get_functiondef(p.oid) ilike '%Previous certification proof preserved after replacement%'
    )
  union all select 4, 'restore_recovery_record does not auto-activate profiles',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'restore_recovery_record'
        and pg_get_functiondef(p.oid) ilike '%is_active = false%'
        and pg_get_functiondef(p.oid) not ilike '%is_active = (approval_status = ''approved'')%'
    )
  union all select 5, 'direct delete no longer uses a 15-minute saved-record loophole for documents',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'prevent_direct_recoverable_delete'
        and pg_get_functiondef(p.oid) ilike '%Incomplete certification create rollback only%'
    )
  union all select 6, 'saved-file storage delete policy is restricted',
    exists (
      select 1 from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and policyname = 'Users delete own or managed storage objects'
        and qual ilike '%storage_path_is_saved_business_file%'
    )
  union all select 7, 'project hard-delete still blocks financial history',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'admin_hard_delete_project'
        and pg_get_functiondef(p.oid) ilike '%protected financial history%'
    )
  union all select 8, 'project hard-delete blocks cascade of saved records',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'admin_hard_delete_project'
        and pg_get_functiondef(p.oid) ilike '%saved records that must go through Recovery Center%'
    )
)
select 0 as n, format('SUMMARY: %s of %s checks pass', count(*) filter (where ok), count(*)) as check_name,
  case when bool_and(ok) then 'PASS' else 'FAIL' end as result
from checks
union all
select n, check_name, case when ok then 'PASS' else 'FAIL' end from checks
order by n;
