-- TAMAY MANAGEMENT — Universal Recovery Center validation follow-up preflight (READ-ONLY).
-- Run AFTER Phase 1 and Universal are present, BEFORE 20261224030000.
-- Does not change data.

with checks as (
  select 1 as n, 'Phase 1 recovery_registry exists' as check_name,
    exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'recovery_registry') as ok
  union all select 2, 'Universal recovered_at exists',
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'documents' and column_name = 'recovered_at'
    )
  union all select 3, 'set_certification_proof exists',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'set_certification_proof'
    )
  union all select 4, 'follow-up not installed yet (expected before install)',
    not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'storage_path_is_saved_business_file'
    )
)
select 0 as n, format('SUMMARY: %s of %s checks pass', count(*) filter (where ok), count(*)) as check_name,
  case when bool_and(ok) then 'PASS' else 'FAIL' end as result
from checks
union all
select n, check_name, case when ok then 'PASS' else 'FAIL' end from checks
order by n;
