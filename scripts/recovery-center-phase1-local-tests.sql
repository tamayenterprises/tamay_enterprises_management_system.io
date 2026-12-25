-- TAMAY MANAGEMENT — Recovery Center Phase 1 local database tests.
-- LOCAL / DEVELOPMENT ONLY. Wrap in a transaction and roll back.
-- Do not run on Production.

begin;

-- Structural assertions (safe on a migrated local database)
do $$
begin
  if not exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'recovery_registry'
  ) then
    raise exception 'recovery_registry missing';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'project_payments' and column_name = 'void_reason'
  ) then
    raise exception 'void_reason missing';
  end if;

  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('void_project_payment', 'restore_project_payment')
      and p.prosecdef is not true
  ) then
    raise exception 'void/restore functions must be security definer with explicit auth checks';
  end if;
end $$;

-- Existing active payment totals remain readable and unchanged by this test file.
select
  count(*) as payment_rows,
  coalesce(sum(actual_amount) filter (where status <> 'void'), 0) as active_received_total
from public.project_payments;

rollback;

select 'Recovery Center Phase 1 local structural tests rolled back' as status;
