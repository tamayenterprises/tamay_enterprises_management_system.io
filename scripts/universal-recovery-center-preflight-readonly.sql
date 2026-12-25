-- TAMAY MANAGEMENT — Universal Recovery Center preflight (READ-ONLY).
-- Run after Phase 1 is present. Does not change data.

with checks as (
  select 1 as n, 'Phase 1 recovery_registry exists' as check_name,
    exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = 'recovery_registry'
    ) as ok
  union all select 2, 'Phase 1 void_project_payment exists',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'void_project_payment'
    )
  union all select 3, 'documents table exists',
    exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'documents')
  union all select 4, 'universal migration not installed yet (expected before install)',
    not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'documents' and column_name = 'recovered_at'
    )
)
select 0 as n, format('SUMMARY: %s of %s checks pass', count(*) filter (where ok), count(*)) as check_name,
  case when bool_and(ok) then 'PASS' else 'FAIL' end as result
from checks
union all
select n, check_name, case when ok then 'PASS' else 'FAIL' end from checks
order by n;
