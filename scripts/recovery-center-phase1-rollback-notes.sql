-- TAMAY MANAGEMENT — Recovery Center Phase 1 rollback notes.
-- LOCAL / DEVELOPMENT ONLY. Do not run on Production unless Carlos approves.
-- This file is documentation plus optional local rollback statements.
-- Rolling back does NOT restore voided payments and does NOT change balances.

-- Optional local rollback (uncomment only on a disposable local database):
-- drop function if exists public.list_client_voided_payment_summaries(uuid);
-- drop function if exists public.register_historical_voided_payments();
-- drop function if exists public.restore_project_payment(uuid, uuid, text);
-- drop function if exists public.void_project_payment(uuid, text);
-- drop function if exists public.recovery_external_payment_block_reason(public.project_payments);
-- drop function if exists public.recovery_payment_conflicts(public.project_payments);
-- drop function if exists public.recovery_upsert_payment_entry(public.project_payments, text, text, text);
-- drop function if exists public.recovery_previous_payment_status(uuid);
-- drop function if exists public.recovery_require_management();
-- drop trigger if exists project_payments_prevent_protected_delete on public.project_payments;
-- drop function if exists public.prevent_protected_project_payment_delete();
-- drop table if exists public.recovery_registry;
-- alter table public.project_payments drop column if exists void_reason;
-- Restore valid_pm_page_keys() from 20261027040000_project_manager_page_access.sql if needed.

select 'Recovery Center Phase 1 rollback notes only. No objects were dropped.' as status;
