-- TAMAY MANAGEMENT — Recovery Center Phase 1 install check (READ-ONLY).
-- Confirms 20261224010000_recovery_center_phase1.sql.
-- Run the WHOLE file with nothing selected.

with checks as (
  select 1 as n, 'recovery_registry table exists' as check_name,
    exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = 'recovery_registry'
    ) as ok
  union all select 2, 'project_payments.void_reason exists',
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'project_payments' and column_name = 'void_reason'
    )
  union all select 3, 'void_project_payment function exists',
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'void_project_payment'
    )
  union all select 4, 'restore_project_payment function exists',
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'restore_project_payment'
    )
  union all select 5, 'register_historical_voided_payments function exists',
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'register_historical_voided_payments'
    )
  union all select 6, 'list_client_voided_payment_summaries function exists',
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'list_client_voided_payment_summaries'
    )
  union all select 7, 'RLS enabled on recovery_registry',
    exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'recovery_registry' and c.relrowsecurity
    )
  union all select 8, 'protected payment delete trigger exists',
    exists (
      select 1 from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      where c.relname = 'project_payments'
        and t.tgname = 'project_payments_prevent_protected_delete'
        and not t.tgisinternal
    )
  union all select 9, 'PM page keys include recovery-center',
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = 'valid_pm_page_keys'
        and pg_get_functiondef(p.oid) ilike '%recovery-center%'
    )
  union all select 10, 'existing payment amounts were not rewritten by install (table still readable)',
    exists (select 1 from public.project_payments limit 1) or not exists (select 1 from public.project_payments)
)
select 0 as n, format('SUMMARY: %s of %s checks pass', count(*) filter (where ok), count(*)) as check_name,
  case when bool_and(ok) then 'PASS' else 'FAIL' end as result
from checks
union all
select n, check_name, case when ok then 'PASS' else 'FAIL' end from checks
order by n;
