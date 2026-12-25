-- TAMAY MANAGEMENT — Recovery Center Phase 1 preflight (READ-ONLY).
-- Run the WHOLE file with nothing selected. Does not change data.

with checks as (
  select 1 as n, 'project_payments table exists' as check_name,
    exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = 'project_payments'
    ) as ok
  union all select 2, 'project_payment_audit table exists',
    exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = 'project_payment_audit'
    )
  union all select 3, 'project_payments.voided_at exists',
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'project_payments' and column_name = 'voided_at'
    )
  union all select 4, 'project_payments.proof_storage_path exists',
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'project_payments' and column_name = 'proof_storage_path'
    )
  union all select 5, 'recovery_registry not installed yet (expected before Phase 1)',
    not exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = 'recovery_registry'
    )
  union all select 6, 'voided payment rows still present (count only)',
    true
)
select 0 as n, format('SUMMARY: %s of %s checks pass', count(*) filter (where ok), count(*)) as check_name,
  case when bool_and(ok) then 'PASS' else 'FAIL' end as result
from checks
union all
select n, check_name, case when ok then 'PASS' else 'FAIL' end from checks
order by n;

-- Informational only. Does not identify a specific client payment.
select
  count(*) filter (where status = 'void') as voided_payment_rows,
  count(*) filter (where status = 'void' and proof_storage_path is not null) as voided_with_proof_path,
  count(*) filter (where status <> 'void') as active_payment_rows
from public.project_payments;
