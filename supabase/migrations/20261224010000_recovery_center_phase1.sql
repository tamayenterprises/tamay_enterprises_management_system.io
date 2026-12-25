-- Recovery Center Phase 1: payment preservation, void/restore, thin registry.
-- ADDITIVE. Does not change existing payment amounts or project balances.
-- Does not enable permanent deletion. Do NOT apply to Production until Carlos reviews.

-- ---------------------------------------------------------------------------
-- 1. Payment void reason (reuse existing voided_at / voided_by)
-- ---------------------------------------------------------------------------
alter table public.project_payments
  add column if not exists void_reason text;

comment on column public.project_payments.void_reason is
  'Required management reason for the latest void. Historical reasons also live in project_payment_audit.';

-- ---------------------------------------------------------------------------
-- 2. Thin recovery registry (references original rows; never clones files)
-- ---------------------------------------------------------------------------
create table if not exists public.recovery_registry (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  original_record_id uuid not null,
  record_type text not null,
  original_module text not null,
  removal_action text not null,
  removed_by uuid references public.profiles (id) on delete set null,
  removed_at timestamptz,
  removal_reason text,
  recovery_status text not null default 'recoverable',
  protection_classification text not null default 'protected_financial',
  previous_status text,
  previous_amount numeric(12, 2),
  previous_received_on date,
  restored_by uuid references public.profiles (id) on delete set null,
  restored_at timestamptz,
  restoration_note text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recovery_registry_record_type_chk check (
    record_type in ('project_payment')
  ),
  constraint recovery_registry_module_chk check (
    original_module in ('project_finance')
  ),
  constraint recovery_registry_action_chk check (
    removal_action in ('void')
  ),
  constraint recovery_registry_status_chk check (
    recovery_status in ('recoverable', 'restored', 'blocked_review')
  ),
  constraint recovery_registry_protection_chk check (
    protection_classification in ('protected_financial', 'protected_historical', 'standard')
  ),
  constraint recovery_registry_unique_record unique (organization_id, record_type, original_record_id)
);

create index if not exists recovery_registry_org_status_idx
  on public.recovery_registry (organization_id, recovery_status, removed_at desc);

create index if not exists recovery_registry_project_idx
  on public.recovery_registry (project_id, recovery_status);

drop trigger if exists recovery_registry_updated_at on public.recovery_registry;
create trigger recovery_registry_updated_at
  before update on public.recovery_registry
  for each row execute function public.set_updated_at();

alter table public.recovery_registry enable row level security;
revoke all on public.recovery_registry from anon, authenticated;
grant select on public.recovery_registry to authenticated;

drop policy if exists "Managers view recovery registry" on public.recovery_registry;
create policy "Managers view recovery registry"
  on public.recovery_registry for select
  to authenticated
  using (public.has_management_role() and public.same_organization(organization_id));

-- No insert/update/delete policies: writes go through authorized RPCs only.

-- ---------------------------------------------------------------------------
-- 3. PM page key for Recovery Center
-- ---------------------------------------------------------------------------
create or replace function public.valid_pm_page_keys()
returns text[]
language sql
immutable
set search_path = public
as $$
  select array[
    'dashboard',
    'projects',
    'schedule',
    'nearby',
    'client-requests',
    'updates',
    'employees',
    'subcontractors',
    'clients',
    'timesheets',
    'work-schedule',
    'activity',
    'certifications',
    'documents',
    'drafts',
    'payments',
    'notifications',
    'recovery-center'
  ]::text[];
$$;

-- ---------------------------------------------------------------------------
-- 4. Protect financial payment rows from direct permanent deletion
--    Project hard-delete cascade still works after the parent row is gone.
-- ---------------------------------------------------------------------------
create or replace function public.prevent_protected_project_payment_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not exists (select 1 from public.projects p where p.id = old.project_id) then
    return old;
  end if;

  if old.status in ('paid', 'partial', 'void')
     or coalesce(old.actual_amount, 0) > 0
     or old.proof_storage_path is not null then
    raise exception 'Protected payment records cannot be permanently deleted'
      using errcode = '42501';
  end if;

  return old;
end;
$$;

drop trigger if exists project_payments_prevent_protected_delete on public.project_payments;
create trigger project_payments_prevent_protected_delete
  before delete on public.project_payments
  for each row execute function public.prevent_protected_project_payment_delete();

-- ---------------------------------------------------------------------------
-- 5. Internal helpers
-- ---------------------------------------------------------------------------
create or replace function public.recovery_require_management()
returns public.profiles
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid();

  if not found
     or v_profile.approval_status <> 'approved'
     or v_profile.is_active is not true
     or v_profile.archived_at is not null
     or v_profile.role not in ('admin', 'project_manager') then
    raise exception 'Recovery Center is limited to authorized management'
      using errcode = '42501';
  end if;

  return v_profile;
end;
$$;

create or replace function public.recovery_previous_payment_status(p_payment_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  select a.old_value into v_status
  from public.project_payment_audit a
  where a.payment_id = p_payment_id
    and a.field_name = 'status'
    and a.new_value = 'void'
    and a.old_value in ('due', 'partial', 'paid')
  order by a.changed_at desc
  limit 1;

  if v_status is null then
    select r.previous_status into v_status
    from public.recovery_registry r
    where r.record_type = 'project_payment'
      and r.original_record_id = p_payment_id
      and r.previous_status in ('due', 'partial', 'paid')
    limit 1;
  end if;

  return v_status;
end;
$$;

create or replace function public.recovery_upsert_payment_entry(
  p_payment public.project_payments,
  p_reason text,
  p_previous_status text,
  p_status text default 'recoverable'
)
returns public.recovery_registry
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.recovery_registry%rowtype;
begin
  insert into public.recovery_registry (
    organization_id,
    project_id,
    original_record_id,
    record_type,
    original_module,
    removal_action,
    removed_by,
    removed_at,
    removal_reason,
    recovery_status,
    protection_classification,
    previous_status,
    previous_amount,
    previous_received_on,
    metadata
  ) values (
    p_payment.organization_id,
    p_payment.project_id,
    p_payment.id,
    'project_payment',
    'project_finance',
    'void',
    p_payment.voided_by,
    coalesce(p_payment.voided_at, now()),
    nullif(btrim(coalesce(p_reason, '')), ''),
    p_status,
    'protected_financial',
    p_previous_status,
    p_payment.actual_amount,
    p_payment.received_on,
    jsonb_build_object(
      'label', p_payment.label,
      'proof_storage_path', p_payment.proof_storage_path,
      'method', p_payment.method,
      'check_reference', p_payment.check_reference
    )
  )
  on conflict (organization_id, record_type, original_record_id) do update
    set project_id = excluded.project_id,
        removed_by = coalesce(excluded.removed_by, public.recovery_registry.removed_by),
        removed_at = coalesce(excluded.removed_at, public.recovery_registry.removed_at),
        removal_reason = coalesce(excluded.removal_reason, public.recovery_registry.removal_reason),
        recovery_status = excluded.recovery_status,
        previous_status = coalesce(excluded.previous_status, public.recovery_registry.previous_status),
        previous_amount = coalesce(excluded.previous_amount, public.recovery_registry.previous_amount),
        previous_received_on = coalesce(excluded.previous_received_on, public.recovery_registry.previous_received_on),
        metadata = public.recovery_registry.metadata || excluded.metadata,
        restored_by = case when excluded.recovery_status = 'recoverable' then null else public.recovery_registry.restored_by end,
        restored_at = case when excluded.recovery_status = 'recoverable' then null else public.recovery_registry.restored_at end,
        updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.recovery_payment_conflicts(p_payment public.project_payments)
returns table (
  id uuid,
  label text,
  actual_amount numeric,
  received_on date,
  method text,
  check_reference text,
  status text,
  created_at timestamptz,
  conflict_reason text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return query
  select
    other.id,
    other.label,
    other.actual_amount,
    other.received_on,
    other.method,
    other.check_reference,
    other.status,
    other.created_at,
    case
      when nullif(btrim(coalesce(p_payment.check_reference, '')), '') is not null
       and lower(btrim(other.check_reference)) = lower(btrim(p_payment.check_reference))
        then 'Matching payment reference'
      when other.actual_amount = p_payment.actual_amount
       and other.received_on is not null
       and p_payment.received_on is not null
       and other.received_on = p_payment.received_on
        then 'Same amount and received date'
      when other.actual_amount = p_payment.actual_amount
       and other.method is not distinct from p_payment.method
       and other.received_on is not null
       and p_payment.received_on is not null
       and abs(other.received_on - p_payment.received_on) <= 14
        then 'Same amount, method, and nearby received date'
      when other.actual_amount = p_payment.actual_amount
       and p_payment.voided_at is not null
       and other.created_at >= p_payment.voided_at
       and (
         other.method is not distinct from p_payment.method
         or other.received_on is not distinct from p_payment.received_on
       )
        then 'Possible replacement recorded after this payment was voided'
      else null
    end as conflict_reason
  from public.project_payments other
  where other.project_id = p_payment.project_id
    and other.organization_id = p_payment.organization_id
    and other.id <> p_payment.id
    and other.status <> 'void'
    and (
      (
        nullif(btrim(coalesce(p_payment.check_reference, '')), '') is not null
        and lower(btrim(coalesce(other.check_reference, ''))) = lower(btrim(p_payment.check_reference))
      )
      or (
        other.actual_amount = p_payment.actual_amount
        and other.received_on is not null
        and p_payment.received_on is not null
        and other.received_on = p_payment.received_on
      )
      or (
        other.actual_amount = p_payment.actual_amount
        and other.method is not distinct from p_payment.method
        and other.received_on is not null
        and p_payment.received_on is not null
        and abs(other.received_on - p_payment.received_on) <= 14
      )
      or (
        other.actual_amount = p_payment.actual_amount
        and p_payment.voided_at is not null
        and other.created_at >= p_payment.voided_at
        and (
          other.method is not distinct from p_payment.method
          or other.received_on is not distinct from p_payment.received_on
        )
      )
    );
end;
$$;

create or replace function public.recovery_external_payment_block_reason(p_payment public.project_payments)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_match_count integer := 0;
  v_unsafe_count integer := 0;
begin
  if p_payment.method is distinct from 'stripe'
     and nullif(btrim(coalesce(p_payment.stripe_payment_link_url, '')), '') is null then
    return null;
  end if;

  -- Phase 1 does not call Stripe. Local Payment History has no refund/dispute fields.
  -- If a matching paid Stripe history row exists, refund/dispute still cannot be verified.
  select count(*) into v_match_count
  from public.payments p
  where p.project_id = p_payment.project_id
    and p.organization_id = p_payment.organization_id
    and p.amount_cents = round(coalesce(p_payment.actual_amount, 0) * 100)
    and coalesce(p.method, 'stripe') = 'stripe';

  select count(*) into v_unsafe_count
  from public.payments p
  where p.project_id = p_payment.project_id
    and p.organization_id = p_payment.organization_id
    and p.amount_cents = round(coalesce(p_payment.actual_amount, 0) * 100)
    and p.status in ('canceled', 'expired');

  if v_unsafe_count > 0 then
    return 'A related Stripe payment is canceled or expired. Restoration is blocked pending administrative review.';
  end if;

  if v_match_count = 0 then
    return 'External Stripe status cannot be verified from local records. Restoration is blocked pending administrative review.';
  end if;

  return 'Stripe refund, reversal, or dispute status cannot be verified in Phase 1. Restoration is blocked pending administrative review.';
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Void payment (management). Preserves row, amount, date, proof.
-- ---------------------------------------------------------------------------
create or replace function public.void_project_payment(
  p_payment_id uuid,
  p_reason text
)
returns public.project_payments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor public.profiles%rowtype;
  v_payment public.project_payments%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_previous text;
begin
  v_actor := public.recovery_require_management();

  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'A void reason is required' using errcode = '22023';
  end if;
  if char_length(v_reason) > 1000 then
    raise exception 'Void reason is too long' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('void_project_payment:' || p_payment_id::text));

  select * into v_payment
  from public.project_payments
  where id = p_payment_id
  for update;

  if not found then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  if v_payment.organization_id is distinct from v_actor.organization_id then
    raise exception 'Cross-organization access is refused' using errcode = '42501';
  end if;

  if v_payment.status = 'void' then
    perform public.recovery_upsert_payment_entry(
      v_payment,
      coalesce(v_payment.void_reason, v_reason),
      public.recovery_previous_payment_status(v_payment.id),
      'recoverable'
    );
    return v_payment;
  end if;

  v_previous := v_payment.status;

  update public.project_payments
  set status = 'void',
      voided_at = now(),
      voided_by = v_actor.id,
      void_reason = v_reason,
      stripe_payment_link_active = false,
      updated_by = v_actor.id,
      updated_at = now()
  where id = v_payment.id
  returning * into v_payment;

  insert into public.project_payment_audit (
    organization_id, project_id, payment_id, entity_type, field_name, old_value, new_value, changed_by
  ) values
    (v_payment.organization_id, v_payment.project_id, v_payment.id, 'payment', 'status', v_previous, 'void', v_actor.id),
    (v_payment.organization_id, v_payment.project_id, v_payment.id, 'payment', 'void_reason', null, v_reason, v_actor.id);

  perform public.recovery_upsert_payment_entry(v_payment, v_reason, v_previous, 'recoverable');

  insert into public.activity_log (
    organization_id, actor_id, entity_type, entity_id, action, metadata
  ) values (
    v_payment.organization_id,
    v_actor.id,
    'project_payment',
    v_payment.id,
    'voided_payment',
    jsonb_build_object(
      'project_id', v_payment.project_id,
      'previous_status', v_previous,
      'amount', v_payment.actual_amount,
      'reason', v_reason
    )
  );

  return v_payment;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Restore original payment (admin only). Optional atomic duplicate reconcile.
-- ---------------------------------------------------------------------------
create or replace function public.restore_project_payment(
  p_payment_id uuid,
  p_confirm_duplicate_id uuid default null,
  p_note text default null
)
returns public.project_payments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor public.profiles%rowtype;
  v_payment public.project_payments%rowtype;
  v_duplicate public.project_payments%rowtype;
  v_duplicate_previous text;
  v_previous text;
  v_block text;
  v_conflict_count integer := 0;
  v_conflict_ok boolean := false;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_registry_updated integer := 0;
begin
  v_actor := public.recovery_require_management();
  if v_actor.role <> 'admin' then
    raise exception 'Only an admin can restore financial payments' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('restore_project_payment:' || p_payment_id::text));

  select * into v_payment
  from public.project_payments
  where id = p_payment_id
  for update;

  if not found then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  if v_payment.organization_id is distinct from v_actor.organization_id then
    raise exception 'Cross-organization access is refused' using errcode = '42501';
  end if;

  if v_payment.status <> 'void' then
    return v_payment;
  end if;

  v_previous := public.recovery_previous_payment_status(v_payment.id);
  if v_previous is null then
    perform public.recovery_upsert_payment_entry(v_payment, v_payment.void_reason, null, 'blocked_review');
    raise exception 'Original payment status could not be established. Administrative review is required.'
      using errcode = 'P0001';
  end if;

  v_block := public.recovery_external_payment_block_reason(v_payment);
  if v_block is not null then
    perform public.recovery_upsert_payment_entry(v_payment, v_payment.void_reason, v_previous, 'blocked_review');
    raise exception '%', v_block using errcode = 'P0001';
  end if;

  select count(*) into v_conflict_count
  from public.recovery_payment_conflicts(v_payment);

  if v_conflict_count > 0 and p_confirm_duplicate_id is null then
    raise exception 'Possible replacement payment requires administrative review before restoration'
      using errcode = 'P0001';
  end if;

  if p_confirm_duplicate_id is not null then
    select exists (
      select 1 from public.recovery_payment_conflicts(v_payment) c where c.id = p_confirm_duplicate_id
    ) into v_conflict_ok;
    if not v_conflict_ok then
      raise exception 'Confirmed duplicate is not an eligible replacement payment' using errcode = '22023';
    end if;

    select * into v_duplicate
    from public.project_payments
    where id = p_confirm_duplicate_id
    for update;

    if not found or v_duplicate.status = 'void' then
      raise exception 'Confirmed duplicate is not an eligible replacement payment' using errcode = '22023';
    end if;

    v_duplicate_previous := v_duplicate.status;

    update public.project_payments
    set status = 'void',
        voided_at = now(),
        voided_by = v_actor.id,
        void_reason = 'Reconciled as duplicate of restored payment ' || v_payment.id::text,
        stripe_payment_link_active = false,
        updated_by = v_actor.id,
        updated_at = now()
    where id = v_duplicate.id
    returning * into v_duplicate;

    insert into public.project_payment_audit (
      organization_id, project_id, payment_id, entity_type, field_name, old_value, new_value, changed_by
    ) values
      (v_duplicate.organization_id, v_duplicate.project_id, v_duplicate.id, 'payment', 'status', v_duplicate_previous, 'void', v_actor.id),
      (v_duplicate.organization_id, v_duplicate.project_id, v_duplicate.id, 'payment', 'void_reason', null,
        v_duplicate.void_reason, v_actor.id);

    perform public.recovery_upsert_payment_entry(
      v_duplicate,
      v_duplicate.void_reason,
      v_duplicate_previous,
      'recoverable'
    );
  end if;

  update public.project_payments
  set status = v_previous,
      updated_by = v_actor.id,
      updated_at = now()
  where id = v_payment.id
  returning * into v_payment;

  insert into public.project_payment_audit (
    organization_id, project_id, payment_id, entity_type, field_name, old_value, new_value, changed_by
  ) values
    (v_payment.organization_id, v_payment.project_id, v_payment.id, 'payment', 'status', 'void', v_previous, v_actor.id),
    (v_payment.organization_id, v_payment.project_id, v_payment.id, 'payment', 'restore', 'void',
      coalesce(v_note, 'Restored original payment record'), v_actor.id);

  update public.recovery_registry
  set recovery_status = 'restored',
      previous_status = v_previous,
      restored_by = v_actor.id,
      restored_at = now(),
      restoration_note = v_note,
      metadata = metadata || jsonb_build_object(
        'restored_from_void', true,
        'confirmed_duplicate_id', p_confirm_duplicate_id
      ),
      updated_at = now()
  where organization_id = v_payment.organization_id
    and record_type = 'project_payment'
    and original_record_id = v_payment.id;

  get diagnostics v_registry_updated = row_count;
  if v_registry_updated = 0 then
    perform public.recovery_upsert_payment_entry(v_payment, v_payment.void_reason, v_previous, 'restored');
    update public.recovery_registry
    set recovery_status = 'restored',
        restored_by = v_actor.id,
        restored_at = now(),
        restoration_note = v_note,
        updated_at = now()
    where organization_id = v_payment.organization_id
      and record_type = 'project_payment'
      and original_record_id = v_payment.id;
  end if;

  insert into public.activity_log (
    organization_id, actor_id, entity_type, entity_id, action, metadata
  ) values (
    v_payment.organization_id,
    v_actor.id,
    'project_payment',
    v_payment.id,
    'restored_payment',
    jsonb_build_object(
      'project_id', v_payment.project_id,
      'restored_status', v_previous,
      'amount', v_payment.actual_amount,
      'confirmed_duplicate_id', p_confirm_duplicate_id
    )
  );

  return v_payment;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Historical compatibility: register existing voided payments without
--    changing statuses, balances, or attachments. Idempotent. Does not restore.
--    Do not run against Production until Carlos approves.
-- ---------------------------------------------------------------------------
create or replace function public.register_historical_voided_payments()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor public.profiles%rowtype;
  v_payment public.project_payments%rowtype;
  v_count integer := 0;
  v_previous text;
begin
  v_actor := public.recovery_require_management();
  if v_actor.role <> 'admin' then
    raise exception 'Only an admin can register historical voided payments' using errcode = '42501';
  end if;

  for v_payment in
    select *
    from public.project_payments
    where organization_id = v_actor.organization_id
      and status = 'void'
  loop
    v_previous := public.recovery_previous_payment_status(v_payment.id);
    perform public.recovery_upsert_payment_entry(
      v_payment,
      v_payment.void_reason,
      v_previous,
      case when v_previous is null then 'blocked_review' else 'recoverable' end
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Client-safe voided payment summaries. Does not weaken table RLS.
-- ---------------------------------------------------------------------------
create or replace function public.list_client_voided_payment_summaries(p_project_id uuid)
returns table (
  id uuid,
  label text,
  expected_amount numeric,
  actual_amount numeric,
  received_on date,
  status text,
  method text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_profile from public.profiles where id = auth.uid();
  if not found
     or v_profile.role <> 'client'
     or v_profile.approval_status <> 'approved'
     or v_profile.is_active is not true
     or v_profile.archived_at is not null
     or not public.is_assigned_to_project(p_project_id) then
    raise exception 'Not authorized to view these payment records' using errcode = '42501';
  end if;

  return query
  select
    pp.id,
    pp.label,
    pp.expected_amount,
    pp.actual_amount,
    pp.received_on,
    pp.status,
    pp.method
  from public.project_payments pp
  where pp.project_id = p_project_id
    and pp.organization_id = v_profile.organization_id
    and pp.status = 'void'
  order by pp.sort_order, pp.created_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Grants
-- ---------------------------------------------------------------------------
revoke all on function public.recovery_require_management() from public, anon, authenticated;
revoke all on function public.recovery_previous_payment_status(uuid) from public, anon, authenticated;
revoke all on function public.recovery_upsert_payment_entry(public.project_payments, text, text, text) from public, anon, authenticated;
revoke all on function public.recovery_payment_conflicts(public.project_payments) from public, anon, authenticated;
revoke all on function public.recovery_external_payment_block_reason(public.project_payments) from public, anon, authenticated;
revoke all on function public.prevent_protected_project_payment_delete() from public, anon, authenticated;

revoke all on function public.void_project_payment(uuid, text) from public, anon;
revoke all on function public.restore_project_payment(uuid, uuid, text) from public, anon;
revoke all on function public.register_historical_voided_payments() from public, anon;
revoke all on function public.list_client_voided_payment_summaries(uuid) from public, anon;

grant execute on function public.void_project_payment(uuid, text) to authenticated;
grant execute on function public.restore_project_payment(uuid, uuid, text) to authenticated;
grant execute on function public.register_historical_voided_payments() to authenticated;
grant execute on function public.list_client_voided_payment_summaries(uuid) to authenticated;
grant execute on function public.valid_pm_page_keys() to authenticated;

select 'Recovery Center Phase 1 installed' as status;
