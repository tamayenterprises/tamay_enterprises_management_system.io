-- TAMAY MANAGEMENT — Internal Next Workday Prep note link install check (READ-ONLY).
-- Confirms 20261205030000_closeout_internal_prep_note.sql.
-- Run the WHOLE file with nothing selected.

with checks as (
  select 1 as n, 'internal_project_note_id column exists' as check_name,
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'daily_project_closeouts'
        and column_name = 'internal_project_note_id'
    ) as ok
  union all select 2, 'complete_daily_project_closeout accepts p_internal_project_note_id',
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = 'complete_daily_project_closeout'
        and pg_get_function_identity_arguments(p.oid) like '%p_internal_project_note_id%'
    )
  union all select 3, 'complete rejects client-visible prep notes',
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = 'complete_daily_project_closeout'
        and pg_get_functiondef(p.oid) ilike '%visible to client off%'
    )
)
select 0 as n, format('SUMMARY: %s of %s checks pass', count(*) filter (where ok), count(*)) as check_name,
  case when bool_and(ok) then 'PASS' else 'FAIL' end as result
from checks
union all
select n, check_name, case when ok then 'PASS' else 'FAIL' end from checks
order by n;
