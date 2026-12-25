-- TAMAY MANAGEMENT — Universal Recovery Center runtime-fixes installed check (READ-ONLY).

with checks as (
  select 1 as n, 'recover_record casts certification status to text' as check_name,
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'recover_record'
        and pg_get_functiondef(p.oid) ilike '%v_cert.status::text%'
    ) as ok
  union all select 2, 'register_historical_recovery_records casts project status to text',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'register_historical_recovery_records'
        and pg_get_functiondef(p.oid) ilike '%v_project.status::text%'
    )
  union all select 3, 'permanent delete no longer deletes storage.objects in SQL',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'permanently_delete_recovery_record'
        and pg_get_functiondef(p.oid) not ilike '%delete from storage.objects%'
        and pg_get_functiondef(p.oid) ilike '%storage_path%'
    )
  union all select 4, 'Phase 1 restore_project_payment still exists',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'restore_project_payment'
    )
)
select 0 as n, format('SUMMARY: %s of %s checks pass', count(*) filter (where ok), count(*)) as check_name,
  case when bool_and(ok) then 'PASS' else 'FAIL' end as result
from checks
union all
select n, check_name, case when ok then 'PASS' else 'FAIL' end from checks
order by n;
