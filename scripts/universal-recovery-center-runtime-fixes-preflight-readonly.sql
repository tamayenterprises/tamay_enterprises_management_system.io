-- TAMAY MANAGEMENT — Universal Recovery Center runtime-fixes preflight (READ-ONLY).
-- Run AFTER Phase 1, Universal, and the validation follow-up. Does not change data.

with checks as (
  select 1 as n, 'validation follow-up storage_path_is_saved_business_file exists' as check_name,
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'storage_path_is_saved_business_file'
    ) as ok
  union all select 2, 'recover_record exists',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'recover_record'
    )
  union all select 3, 'permanently_delete_recovery_record exists',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'permanently_delete_recovery_record'
    )
  union all select 4, 'runtime fixes not installed yet (expected before install)',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'permanently_delete_recovery_record'
        and pg_get_functiondef(p.oid) ilike '%delete from storage.objects%'
    )
)
select 0 as n, format('SUMMARY: %s of %s checks pass', count(*) filter (where ok), count(*)) as check_name,
  case when bool_and(ok) then 'PASS' else 'FAIL' end as result
from checks
union all
select n, check_name, case when ok then 'PASS' else 'FAIL' end from checks
order by n;
