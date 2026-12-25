-- TAMAY MANAGEMENT — Universal Recovery Center installed check (READ-ONLY).

with checks as (
  select 1 as n, 'documents.recovered_at exists' as check_name,
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'documents' and column_name = 'recovered_at'
    ) as ok
  union all select 2, 'recovery_registry.department exists',
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'recovery_registry' and column_name = 'department'
    )
  union all select 3, 'recover_record exists',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'recover_record'
    )
  union all select 4, 'restore_recovery_record exists',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'restore_recovery_record'
    )
  union all select 5, 'permanently_delete_recovery_record exists',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'permanently_delete_recovery_record'
    )
  union all select 6, 'Phase 1 restore_project_payment still exists',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'restore_project_payment'
    )
  union all select 7, 'profiles.recovery_can_restore exists',
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'profiles' and column_name = 'recovery_can_restore'
    )
)
select 0 as n, format('SUMMARY: %s of %s checks pass', count(*) filter (where ok), count(*)) as check_name,
  case when bool_and(ok) then 'PASS' else 'FAIL' end as result
from checks
union all
select n, check_name, case when ok then 'PASS' else 'FAIL' end from checks
order by n;
