-- TAMAY MANAGEMENT — Universal Recovery Center migration status (READ-ONLY).
-- DEVELOPMENT project vxqthqcfdrlzocslgaha or local. Does not install or change data.
-- Run the WHOLE file with nothing selected BEFORE applying any Recovery Center migration.

with checks as (
  select 1 as n, 'project_payments exists' as check_name,
    exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'project_payments') as ok
  union all select 2, 'Phase 1 recovery_registry installed',
    exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'recovery_registry')
  union all select 3, 'Phase 1 void_project_payment installed',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'void_project_payment'
    )
  union all select 4, 'Universal documents.recovered_at installed',
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'documents' and column_name = 'recovered_at'
    )
  union all select 5, 'Universal recover_record installed',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'recover_record'
    )
  union all select 6, 'Validation follow-up storage_path_is_saved_business_file installed',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'storage_path_is_saved_business_file'
    )
  union all select 7, 'Validation follow-up profiles_restore_does_not_reactivate installed',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'profiles_restore_does_not_reactivate'
    )
)
select 0 as n, format('SUMMARY: %s of %s checks currently true', count(*) filter (where ok), count(*)) as check_name,
  'INFO' as result
from checks
union all
select n, check_name, case when ok then 'PRESENT' else 'MISSING' end from checks
order by n;

-- Expected before first Development install:
-- Phase 1 MISSING, Universal MISSING, follow-up MISSING.
-- If Phase 1 is PRESENT, skip file 1 and continue with the next missing file.
-- Do not reapply a migration that is already PRESENT.
