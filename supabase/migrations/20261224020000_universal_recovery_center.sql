-- Universal Recovery Center.
-- ADDITIVE follow-up to 20261224010000_recovery_center_phase1.sql.
-- Extends the existing registry. Does not rewrite payment void/restore, balances, or Stripe handling.
-- Does NOT apply to Production until Carlos reviews. Do not run against live payments.

-- ---------------------------------------------------------------------------
-- 1. Recovery Administrator flags (no new employment role)
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists recovery_can_restore boolean not null default false,
  add column if not exists recovery_can_permanent_delete boolean not null default false;

comment on column public.profiles.recovery_can_restore is
  'Admin-granted Recovery Center restore for non-financial eligible records. Admin always has restore.';
comment on column public.profiles.recovery_can_permanent_delete is
  'Admin-granted Recovery Center permanent delete for eligible records. Admin always has permanent delete.';

grant select (recovery_can_restore, recovery_can_permanent_delete) on public.profiles to authenticated;

create or replace function public.enforce_recovery_admin_flag_writes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.recovery_can_restore is not distinct from old.recovery_can_restore
     and new.recovery_can_permanent_delete is not distinct from old.recovery_can_permanent_delete then
    return new;
  end if;
  if not public.is_admin() then
    raise exception 'Only an admin can assign Recovery Center authorization'
      using errcode = '42501';
  end if;
  if new.role not in ('admin', 'project_manager') then
    new.recovery_can_restore := false;
    new.recovery_can_permanent_delete := false;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_enforce_recovery_admin_flags on public.profiles;
create trigger profiles_enforce_recovery_admin_flags
  before update on public.profiles
  for each row execute function public.enforce_recovery_admin_flag_writes();

-- ---------------------------------------------------------------------------
-- 2. Recoverable-removal columns
-- ---------------------------------------------------------------------------
alter table public.documents
  add column if not exists recovered_at timestamptz,
  add column if not exists recovered_by uuid references public.profiles (id) on delete set null,
  add column if not exists recovery_reason text;

alter table public.certifications
  add column if not exists recovered_at timestamptz,
  add column if not exists recovered_by uuid references public.profiles (id) on delete set null,
  add column if not exists recovery_reason text;

alter table public.work_order_files
  add column if not exists recovered_at timestamptz,
  add column if not exists recovered_by uuid references public.profiles (id) on delete set null,
  add column if not exists recovery_reason text;

alter table public.project_material_finish_photos
  add column if not exists recovered_at timestamptz,
  add column if not exists recovered_by uuid references public.profiles (id) on delete set null,
  add column if not exists recovery_reason text;

alter table public.work_schedule_entries
  add column if not exists recovered_at timestamptz,
  add column if not exists recovered_by uuid references public.profiles (id) on delete set null,
  add column if not exists recovery_reason text;

alter table public.subcontractor_requirements
  add column if not exists recovered_at timestamptz,
  add column if not exists recovered_by uuid references public.profiles (id) on delete set null,
  add column if not exists recovery_reason text;

create index if not exists documents_recovered_idx on public.documents (organization_id, recovered_at);
create index if not exists certifications_recovered_idx on public.certifications (organization_id, recovered_at);
create index if not exists work_order_files_recovered_idx on public.work_order_files (work_order_id, recovered_at);
create index if not exists material_finish_photos_recovered_idx on public.project_material_finish_photos (material_finish_id, recovered_at);
create index if not exists work_schedule_entries_recovered_idx on public.work_schedule_entries (organization_id, recovered_at);

-- ---------------------------------------------------------------------------
-- 3. Extend the existing registry (Phase 1 constraints replaced additively)
-- ---------------------------------------------------------------------------
alter table public.recovery_registry
  add column if not exists department text,
  add column if not exists display_title text,
  add column if not exists original_location text,
  add column if not exists permanently_deleted_by uuid references public.profiles (id) on delete set null,
  add column if not exists permanently_deleted_at timestamptz,
  add column if not exists permanent_delete_reason text;

alter table public.recovery_registry drop constraint if exists recovery_registry_record_type_chk;
alter table public.recovery_registry drop constraint if exists recovery_registry_module_chk;
alter table public.recovery_registry drop constraint if exists recovery_registry_action_chk;
alter table public.recovery_registry drop constraint if exists recovery_registry_status_chk;
alter table public.recovery_registry drop constraint if exists recovery_registry_protection_chk;

alter table public.recovery_registry
  add constraint recovery_registry_record_type_chk check (
    record_type in (
      'project_payment',
      'project_receipt',
      'document',
      'project_photo',
      'client_document',
      'client_photo',
      'certification',
      'material_finish',
      'material_finish_photo',
      'project',
      'profile',
      'nearby_saved_place',
      'work_schedule_entry',
      'work_order_file',
      'subcontractor_requirement'
    )
  ),
  add constraint recovery_registry_module_chk check (
    original_module in (
      'project_finance',
      'project_management',
      'workforce',
      'subcontractors',
      'client_portal',
      'company_operations',
      'nearby_finder',
      'work_schedule',
      'work_orders',
      'documents'
    )
  ),
  add constraint recovery_registry_action_chk check (
    removal_action in ('void', 'remove', 'archive', 'deactivate')
  ),
  add constraint recovery_registry_status_chk check (
    recovery_status in ('recoverable', 'restored', 'blocked_review', 'permanently_deleted')
  ),
  add constraint recovery_registry_protection_chk check (
    protection_classification in (
      'protected_financial',
      'protected_historical',
      'protected_contract',
      'standard'
    )
  );

create index if not exists recovery_registry_org_department_idx
  on public.recovery_registry (organization_id, department, recovery_status, removed_at desc);

-- ---------------------------------------------------------------------------
-- 4. Access helpers
-- ---------------------------------------------------------------------------
create or replace function public.recovery_current_profile()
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
  select * into v_profile from public.profiles where id = auth.uid();
  if not found
     or v_profile.approval_status <> 'approved'
     or v_profile.is_active is not true
     or v_profile.archived_at is not null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  return v_profile;
end;
$$;

create or replace function public.can_view_recovery_center()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.approval_status = 'approved'
      and p.is_active is true
      and p.archived_at is null
      and p.role in ('admin', 'project_manager')
  );
$$;

create or replace function public.can_restore_recovery_record(p_record_type text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if not public.can_view_recovery_center() then
    return false;
  end if;
  select * into v_profile from public.profiles where id = auth.uid();
  if v_profile.role = 'admin' then
    return true;
  end if;
  if p_record_type in ('project_payment', 'project_receipt') then
    return false;
  end if;
  return coalesce(v_profile.recovery_can_restore, false);
end;
$$;

create or replace function public.can_permanently_delete_recovery()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if not public.can_view_recovery_center() then
    return false;
  end if;
  select * into v_profile from public.profiles where id = auth.uid();
  return v_profile.role = 'admin' or coalesce(v_profile.recovery_can_permanent_delete, false);
end;
$$;

drop policy if exists "Managers view recovery registry" on public.recovery_registry;
create policy "Managers view recovery registry"
  on public.recovery_registry for select
  to authenticated
  using (public.can_view_recovery_center() and public.same_organization(organization_id));

-- ---------------------------------------------------------------------------
-- 5. Hide recovered rows from active views; keep files private
-- ---------------------------------------------------------------------------
create or replace function public.recovery_row_visible_in_active_view(p_recovered_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_recovered_at is null or public.can_view_recovery_center();
$$;

drop policy if exists "Hide recovered documents from unauthorized users" on public.documents;
create policy "Hide recovered documents from unauthorized users"
  on public.documents
  as restrictive
  for select
  to authenticated
  using (recovered_at is null or public.can_view_recovery_center());

drop policy if exists "Hide recovered certifications from unauthorized users" on public.certifications;
create policy "Hide recovered certifications from unauthorized users"
  on public.certifications
  as restrictive
  for select
  to authenticated
  using (recovered_at is null or public.can_view_recovery_center());

drop policy if exists "Hide recovered work order files from unauthorized users" on public.work_order_files;
create policy "Hide recovered work order files from unauthorized users"
  on public.work_order_files
  as restrictive
  for select
  to authenticated
  using (recovered_at is null or public.can_view_recovery_center());

drop policy if exists "Hide recovered material photos from unauthorized users" on public.project_material_finish_photos;
create policy "Hide recovered material photos from unauthorized users"
  on public.project_material_finish_photos
  as restrictive
  for select
  to authenticated
  using (recovered_at is null or public.can_view_recovery_center());

drop policy if exists "Hide recovered schedule entries from unauthorized users" on public.work_schedule_entries;
create policy "Hide recovered schedule entries from unauthorized users"
  on public.work_schedule_entries
  as restrictive
  for select
  to authenticated
  using (recovered_at is null or public.can_view_recovery_center());

drop policy if exists "Hide recovered custom requirements from unauthorized users" on public.subcontractor_requirements;
create policy "Hide recovered custom requirements from unauthorized users"
  on public.subcontractor_requirements
  as restrictive
  for select
  to authenticated
  using (recovered_at is null or public.can_view_recovery_center());

create or replace function public.storage_path_recovered_from_current_user(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (
      exists (
        select 1 from public.documents d
        where d.storage_path = p_name and d.recovered_at is not null
      )
      or exists (
        select 1 from public.project_material_finish_photos p
        where p.storage_path = p_name and p.recovered_at is not null
      )
      or exists (
        select 1 from public.work_order_files f
        where f.storage_path = p_name and f.recovered_at is not null
      )
      or exists (
        select 1 from public.certifications c
        where c.document_url = p_name and c.recovered_at is not null
      )
    )
    and not public.can_view_recovery_center();
$$;

drop policy if exists "Approved users read permitted storage" on storage.objects;
create policy "Approved users read permitted storage"
  on storage.objects for select
  using (
    public.is_approved_user()
    and not public.storage_path_recovered_from_current_user(name)
    and (
      bucket_id = 'avatars'
      or (
        bucket_id = 'documents'
        and (
          public.has_management_role()
          or (
            (storage.foldername(name))[1] = auth.uid()::text
            and not public.storage_path_hidden_from_current_user(name)
          )
        )
      )
      or (
        bucket_id = 'project-files'
        and (
          public.has_management_role()
          or (
            (
              (storage.foldername(name))[1] = auth.uid()::text
              or case
                when (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then public.is_assigned_to_project(((storage.foldername(name))[2])::uuid)
                else false
              end
            )
            and not public.storage_path_hidden_from_current_user(name)
          )
        )
      )
    )
  );

drop policy if exists "Subcontractors read Tamay shared resource files" on storage.objects;
create policy "Subcontractors read Tamay shared resource files"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'documents'
    and (storage.foldername(name))[2] = 'shared-subcontractors'
    and public.is_approved_user()
    and (public.current_user_is_subcontractor() or public.has_management_role())
    and public.is_management_profile_text((storage.foldername(name))[1])
    and not public.storage_path_recovered_from_current_user(name)
  );

drop policy if exists "Work order files readable by management or assigned subcontractor" on storage.objects;
create policy "Work order files readable by management or assigned subcontractor"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'work-order-files'
    and not public.storage_path_recovered_from_current_user(name)
    and (
      public.can_access_work_order(public.work_order_folder_id(name))
      or ((storage.foldername(name))[2] = 'reference' and public.has_open_work_order_offer(public.work_order_folder_id(name)))
    )
  );

create or replace function public.storage_path_hidden_from_current_user(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.documents d
    where d.storage_path = p_name
      and (
        d.recovered_at is not null
        or not public.can_view_document_row(
          d.owner_id, d.uploaded_by, d.project_id, d.category, d.mime_type, d.team_visible
        )
      )
  );
$$;

-- Direct hard-delete of recoverable rows is refused. Permanent delete uses a transaction flag.
create or replace function public.prevent_direct_recoverable_delete()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_created timestamptz;
  v_owner uuid;
begin
  if current_setting('app.allow_recovery_permanent_delete', true) = 'on' then
    return old;
  end if;
  if current_setting('app.allow_project_hard_delete', true) = 'on' then
    return old;
  end if;
  if tg_table_name in ('documents', 'certifications', 'work_order_files', 'project_material_finish_photos', 'work_schedule_entries', 'subcontractor_requirements')
     and (to_jsonb(old)->>'recovered_at') is not null then
    raise exception 'This record must be moved to Recovery Center instead of deleted'
      using errcode = '42501';
  end if;

  -- Allow same-user rollback of a just-created row after a failed upload.
  v_created := nullif(to_jsonb(old)->>'created_at', '')::timestamptz;
  v_owner := coalesce(
    nullif(to_jsonb(old)->>'uploaded_by', '')::uuid,
    nullif(to_jsonb(old)->>'created_by', '')::uuid,
    nullif(to_jsonb(old)->>'added_by', '')::uuid
  );
  if v_created is not null
     and v_created > now() - interval '15 minutes'
     and v_owner is not distinct from auth.uid() then
    return old;
  end if;

  raise exception 'This record must be moved to Recovery Center instead of deleted'
    using errcode = '42501';
end;
$$;

drop trigger if exists documents_prevent_direct_delete on public.documents;
create trigger documents_prevent_direct_delete
  before delete on public.documents
  for each row execute function public.prevent_direct_recoverable_delete();

drop trigger if exists certifications_prevent_direct_delete on public.certifications;
create trigger certifications_prevent_direct_delete
  before delete on public.certifications
  for each row execute function public.prevent_direct_recoverable_delete();

drop trigger if exists work_order_files_prevent_direct_delete on public.work_order_files;
create trigger work_order_files_prevent_direct_delete
  before delete on public.work_order_files
  for each row execute function public.prevent_direct_recoverable_delete();

drop trigger if exists material_finish_photos_prevent_direct_delete on public.project_material_finish_photos;
create trigger material_finish_photos_prevent_direct_delete
  before delete on public.project_material_finish_photos
  for each row execute function public.prevent_direct_recoverable_delete();

drop trigger if exists work_schedule_entries_prevent_direct_delete on public.work_schedule_entries;
create trigger work_schedule_entries_prevent_direct_delete
  before delete on public.work_schedule_entries
  for each row execute function public.prevent_direct_recoverable_delete();

drop trigger if exists subcontractor_requirements_prevent_direct_delete on public.subcontractor_requirements;
create trigger subcontractor_requirements_prevent_direct_delete
  before delete on public.subcontractor_requirements
  for each row execute function public.prevent_direct_recoverable_delete();

-- ---------------------------------------------------------------------------
-- 6. Registry upsert
-- ---------------------------------------------------------------------------
create or replace function public.recovery_upsert_entry(
  p_organization_id uuid,
  p_project_id uuid,
  p_original_record_id uuid,
  p_record_type text,
  p_original_module text,
  p_removal_action text,
  p_removed_by uuid,
  p_removed_at timestamptz,
  p_removal_reason text,
  p_recovery_status text,
  p_protection text,
  p_department text,
  p_display_title text,
  p_original_location text,
  p_previous_status text default null,
  p_metadata jsonb default '{}'::jsonb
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
    organization_id, project_id, original_record_id, record_type, original_module,
    removal_action, removed_by, removed_at, removal_reason, recovery_status,
    protection_classification, department, display_title, original_location,
    previous_status, metadata
  ) values (
    p_organization_id, p_project_id, p_original_record_id, p_record_type, p_original_module,
    p_removal_action, p_removed_by, coalesce(p_removed_at, now()),
    nullif(btrim(coalesce(p_removal_reason, '')), ''),
    p_recovery_status, p_protection, p_department, p_display_title, p_original_location,
    p_previous_status, coalesce(p_metadata, '{}'::jsonb)
  )
  on conflict (organization_id, record_type, original_record_id) do update
    set project_id = excluded.project_id,
        original_module = excluded.original_module,
        removal_action = excluded.removal_action,
        removed_by = coalesce(excluded.removed_by, public.recovery_registry.removed_by),
        removed_at = coalesce(excluded.removed_at, public.recovery_registry.removed_at),
        removal_reason = coalesce(excluded.removal_reason, public.recovery_registry.removal_reason),
        recovery_status = excluded.recovery_status,
        protection_classification = excluded.protection_classification,
        department = coalesce(excluded.department, public.recovery_registry.department),
        display_title = coalesce(excluded.display_title, public.recovery_registry.display_title),
        original_location = coalesce(excluded.original_location, public.recovery_registry.original_location),
        previous_status = coalesce(excluded.previous_status, public.recovery_registry.previous_status),
        metadata = public.recovery_registry.metadata || excluded.metadata,
        restored_by = case when excluded.recovery_status = 'recoverable' then null else public.recovery_registry.restored_by end,
        restored_at = case when excluded.recovery_status = 'recoverable' then null else public.recovery_registry.restored_at end,
        permanently_deleted_by = case when excluded.recovery_status = 'permanently_deleted' then public.recovery_registry.permanently_deleted_by else null end,
        permanently_deleted_at = case when excluded.recovery_status = 'permanently_deleted' then public.recovery_registry.permanently_deleted_at else null end,
        updated_at = now()
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.recovery_log_event(
  p_organization_id uuid,
  p_actor uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_action text,
  p_metadata jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.activity_log (
    organization_id, actor_id, entity_type, entity_id, action, metadata
  ) values (
    p_organization_id, p_actor, p_entity_type, p_entity_id, p_action, coalesce(p_metadata, '{}'::jsonb)
  );
end;
$$;

create or replace function public.document_recovery_type(p_doc public.documents)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
  v_photo boolean := p_doc.category = 'work_photo' or coalesce(p_doc.mime_type, '') ilike 'image/%';
begin
  select role into v_role from public.profiles where id = coalesce(p_doc.uploaded_by, p_doc.owner_id);
  if v_role = 'client' and v_photo then
    return 'client_photo';
  end if;
  if v_role = 'client' then
    return 'client_document';
  end if;
  if v_photo then
    return 'project_photo';
  end if;
  return 'document';
end;
$$;

create or replace function public.document_protection(p_doc public.documents)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_doc.category = 'contract' then 'protected_contract'
    when p_doc.category in ('identification') then 'protected_historical'
    else 'standard'
  end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Recover / restore / inspect / permanent delete handlers
-- ---------------------------------------------------------------------------
create or replace function public.recover_document_row(p_document_id uuid, p_reason text)
returns public.documents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor public.profiles%rowtype;
  v_doc public.documents%rowtype;
  v_type text;
  v_dept text;
  v_module text;
begin
  v_actor := public.recovery_current_profile();
  perform pg_advisory_xact_lock(hashtext('recover_document:' || p_document_id::text));

  select * into v_doc from public.documents where id = p_document_id for update;
  if not found then
    raise exception 'Document not found' using errcode = 'P0002';
  end if;
  if v_doc.organization_id is distinct from v_actor.organization_id then
    raise exception 'Cross-organization access is refused' using errcode = '42501';
  end if;
  if not public.can_modify_document_row(v_doc.owner_id, v_doc.uploaded_by, v_doc.project_id, v_doc.category, v_doc.mime_type) then
    raise exception 'You do not have permission to remove this file.' using errcode = '42501';
  end if;

  if v_doc.recovered_at is not null then
    return v_doc;
  end if;

  update public.documents
  set recovered_at = now(),
      recovered_by = v_actor.id,
      recovery_reason = nullif(btrim(coalesce(p_reason, '')), ''),
      updated_at = now()
  where id = v_doc.id
  returning * into v_doc;

  v_type := public.document_recovery_type(v_doc);
  v_dept := case
    when v_type in ('client_document', 'client_photo') then 'client_portal'
    when v_doc.requirement_key is not null then 'subcontractors'
    when v_doc.project_id is not null then 'project_management'
    when v_doc.owner_id is not null then 'workforce'
    else 'company_operations'
  end;
  v_module := case
    when v_doc.project_id is not null then 'project_management'
    when v_doc.requirement_key is not null then 'subcontractors'
    else 'documents'
  end;

  perform public.recovery_upsert_entry(
    v_doc.organization_id, v_doc.project_id, v_doc.id, v_type, v_module, 'remove',
    v_actor.id, v_doc.recovered_at, v_doc.recovery_reason, 'recoverable',
    public.document_protection(v_doc), v_dept, v_doc.name,
    case when v_doc.project_id is not null then 'Project files' else 'Documents' end,
    null,
    jsonb_build_object(
      'category', v_doc.category,
      'storage_path', v_doc.storage_path,
      'owner_id', v_doc.owner_id,
      'team_visible', v_doc.team_visible
    )
  );

  perform public.recovery_log_event(
    v_doc.organization_id, v_actor.id, 'document', v_doc.id, 'removed_to_recovery',
    jsonb_build_object('name', v_doc.name, 'record_type', v_type)
  );
  return v_doc;
end;
$$;

create or replace function public.recover_record(
  p_record_type text,
  p_record_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor public.profiles%rowtype;
  v_doc public.documents%rowtype;
  v_cert public.certifications%rowtype;
  v_photo public.project_material_finish_photos%rowtype;
  v_finish public.project_material_finishes%rowtype;
  v_file public.work_order_files%rowtype;
  v_order public.work_orders%rowtype;
  v_req public.subcontractor_requirements%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  v_actor := public.recovery_current_profile();

  if p_record_type in ('document', 'project_photo', 'client_document', 'client_photo') then
    v_doc := public.recover_document_row(p_record_id, v_reason);
    return jsonb_build_object('id', v_doc.id, 'record_type', public.document_recovery_type(v_doc), 'recovered_at', v_doc.recovered_at);
  end if;

  if p_record_type = 'certification' then
    if not public.has_management_role() then
      raise exception 'Ask an admin to delete this certification' using errcode = '42501';
    end if;
    perform pg_advisory_xact_lock(hashtext('recover_certification:' || p_record_id::text));
    select * into v_cert from public.certifications where id = p_record_id for update;
    if not found or v_cert.organization_id is distinct from v_actor.organization_id then
      raise exception 'Certification not found' using errcode = '42501';
    end if;
    if v_cert.recovered_at is null then
      update public.certifications
      set recovered_at = now(), recovered_by = v_actor.id, recovery_reason = v_reason, updated_at = now()
      where id = v_cert.id
      returning * into v_cert;
      if v_cert.document_url is not null then
        update public.documents
        set recovered_at = coalesce(recovered_at, now()),
            recovered_by = coalesce(recovered_by, v_actor.id),
            recovery_reason = coalesce(recovery_reason, v_reason)
        where storage_path = v_cert.document_url
          and category = 'certification'
          and organization_id = v_cert.organization_id
          and recovered_at is null;
      end if;
    end if;
    perform public.recovery_upsert_entry(
      v_cert.organization_id, null, v_cert.id, 'certification', 'workforce', 'remove',
      v_actor.id, v_cert.recovered_at, v_reason, 'recoverable', 'protected_historical',
      'workforce', v_cert.name, 'Certifications', v_cert.status::text,
      jsonb_build_object('profile_id', v_cert.profile_id, 'document_url', v_cert.document_url)
    );
    perform public.recovery_log_event(v_cert.organization_id, v_actor.id, 'certification', v_cert.id, 'removed_to_recovery', jsonb_build_object('name', v_cert.name));
    return jsonb_build_object('id', v_cert.id, 'record_type', 'certification', 'document_url', v_cert.document_url);
  end if;

  if p_record_type = 'material_finish_photo' then
    if not public.has_management_role() then
      raise exception 'Only management can remove material photos' using errcode = '42501';
    end if;
    select * into v_photo from public.project_material_finish_photos where id = p_record_id for update;
    if not found then
      raise exception 'Photo not found' using errcode = 'P0002';
    end if;
    select * into v_finish from public.project_material_finishes where id = v_photo.material_finish_id;
    if v_finish.organization_id is distinct from v_actor.organization_id then
      raise exception 'Cross-organization access is refused' using errcode = '42501';
    end if;
    if v_photo.recovered_at is null then
      update public.project_material_finish_photos
      set recovered_at = now(), recovered_by = v_actor.id, recovery_reason = v_reason
      where id = v_photo.id
      returning * into v_photo;
    end if;
    perform public.recovery_upsert_entry(
      v_finish.organization_id, v_finish.project_id, v_photo.id, 'material_finish_photo', 'project_management', 'remove',
      v_actor.id, v_photo.recovered_at, v_reason, 'recoverable', 'standard',
      'project_management', coalesce(v_finish.product_name, v_finish.room_location, 'Material photo'),
      'Materials & Finishes', null,
      jsonb_build_object('storage_path', v_photo.storage_path, 'material_finish_id', v_photo.material_finish_id)
    );
    return jsonb_build_object('id', v_photo.id, 'record_type', 'material_finish_photo');
  end if;

  if p_record_type = 'work_order_file' then
    select * into v_file from public.work_order_files where id = p_record_id for update;
    if not found or v_file.organization_id is distinct from v_actor.organization_id then
      raise exception 'File not found' using errcode = 'P0002';
    end if;
    if not (public.can_manage_work_order(v_file.work_order_id) or v_file.uploaded_by = v_actor.id) then
      raise exception 'You do not have permission to remove this file.' using errcode = '42501';
    end if;
    select * into v_order from public.work_orders where id = v_file.work_order_id;
    if v_file.recovered_at is null then
      update public.work_order_files
      set recovered_at = now(), recovered_by = v_actor.id, recovery_reason = v_reason
      where id = v_file.id
      returning * into v_file;
    end if;
    perform public.recovery_upsert_entry(
      v_file.organization_id, v_order.project_id, v_file.id, 'work_order_file', 'work_orders', 'remove',
      v_actor.id, v_file.recovered_at, v_reason, 'recoverable',
      case when v_file.category = 'contract' then 'protected_contract' else 'standard' end,
      'subcontractors', v_file.name, 'Work Orders', null,
      jsonb_build_object('storage_path', v_file.storage_path, 'work_order_id', v_file.work_order_id, 'kind', v_file.kind)
    );
    return jsonb_build_object('id', v_file.id, 'record_type', 'work_order_file');
  end if;

  if p_record_type = 'subcontractor_requirement' then
    if not public.has_management_role() then
      raise exception 'Only management can remove requirements' using errcode = '42501';
    end if;
    select * into v_req from public.subcontractor_requirements where id = p_record_id for update;
    if not found or v_req.organization_id is distinct from v_actor.organization_id then
      raise exception 'Requirement not found' using errcode = 'P0002';
    end if;
    if v_req.requirement_key <> 'other' then
      raise exception 'Standard requirements stay on the profile. Custom requirements can be recovered.' using errcode = '22023';
    end if;
    if v_req.recovered_at is null then
      update public.subcontractor_requirements
      set recovered_at = now(), recovered_by = v_actor.id, recovery_reason = v_reason, updated_at = now()
      where id = v_req.id
      returning * into v_req;
    end if;
    perform public.recovery_upsert_entry(
      v_req.organization_id, null, v_req.id, 'subcontractor_requirement', 'subcontractors', 'remove',
      v_actor.id, v_req.recovered_at, v_reason, 'recoverable', 'standard',
      'subcontractors', coalesce(v_req.custom_label, 'Custom requirement'), 'Subcontractor requirements', null,
      jsonb_build_object('profile_id', v_req.profile_id)
    );
    return jsonb_build_object('id', v_req.id, 'record_type', 'subcontractor_requirement');
  end if;

  raise exception 'Unsupported recovery record type' using errcode = '22023';
end;
$$;

create or replace function public.inspect_recovery_record(p_registry_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor public.profiles%rowtype;
  v_row public.recovery_registry%rowtype;
  v_payload jsonb := '{}'::jsonb;
begin
  if not public.can_view_recovery_center() then
    raise exception 'Recovery Center is limited to authorized management' using errcode = '42501';
  end if;
  v_actor := public.recovery_current_profile();
  select * into v_row from public.recovery_registry where id = p_registry_id;
  if not found or v_row.organization_id is distinct from v_actor.organization_id then
    raise exception 'Recovery record not found' using errcode = 'P0002';
  end if;

  if v_row.record_type = 'project_payment' then
    select jsonb_build_object(
      'id', p.id, 'label', p.label, 'actual_amount', p.actual_amount, 'received_on', p.received_on,
      'status', p.status, 'void_reason', p.void_reason, 'has_proof', p.proof_storage_path is not null
    ) into v_payload
    from public.project_payments p where p.id = v_row.original_record_id;
  elsif v_row.record_type = 'project_receipt' then
    select jsonb_build_object(
      'id', r.id, 'amount', r.amount, 'received_on', r.received_on, 'status', r.status,
      'has_proof', r.proof_storage_path is not null, 'notes', r.notes
    ) into v_payload
    from public.project_receipts r where r.id = v_row.original_record_id;
  elsif v_row.record_type in ('document', 'project_photo', 'client_document', 'client_photo') then
    select jsonb_build_object(
      'id', d.id, 'name', d.name, 'category', d.category, 'project_id', d.project_id,
      'owner_id', d.owner_id, 'team_visible', d.team_visible, 'storage_path', d.storage_path,
      'mime_type', d.mime_type, 'recovered_at', d.recovered_at
    ) into v_payload
    from public.documents d where d.id = v_row.original_record_id;
  elsif v_row.record_type = 'certification' then
    select jsonb_build_object(
      'id', c.id, 'name', c.name, 'profile_id', c.profile_id, 'status', c.status,
      'expiration_date', c.expiration_date, 'has_proof', c.document_url is not null
    ) into v_payload
    from public.certifications c where c.id = v_row.original_record_id;
  elsif v_row.record_type = 'project' then
    select jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status, 'archived_at', p.archived_at)
    into v_payload from public.projects p where p.id = v_row.original_record_id;
  elsif v_row.record_type = 'profile' then
    select jsonb_build_object(
      'id', p.id, 'role', p.role, 'archived_at', p.archived_at, 'is_active', p.is_active,
      'approval_status', p.approval_status
    ) into v_payload from public.profiles p where p.id = v_row.original_record_id;
  elsif v_row.record_type = 'material_finish' then
    select jsonb_build_object('id', m.id, 'room_location', m.room_location, 'product_name', m.product_name, 'archived_at', m.archived_at)
    into v_payload from public.project_material_finishes m where m.id = v_row.original_record_id;
  elsif v_row.record_type = 'material_finish_photo' then
    select jsonb_build_object('id', p.id, 'storage_path', p.storage_path, 'material_finish_id', p.material_finish_id)
    into v_payload from public.project_material_finish_photos p where p.id = v_row.original_record_id;
  elsif v_row.record_type = 'nearby_saved_place' then
    select jsonb_build_object('id', n.id, 'business_name', n.business_name, 'place_type', n.place_type, 'archived_at', n.archived_at)
    into v_payload from public.nearby_saved_places n where n.id = v_row.original_record_id;
  elsif v_row.record_type = 'work_schedule_entry' then
    select jsonb_build_object('id', e.id, 'task', e.task, 'work_date', e.work_date, 'project_id', e.project_id)
    into v_payload from public.work_schedule_entries e where e.id = v_row.original_record_id;
  elsif v_row.record_type = 'work_order_file' then
    select jsonb_build_object('id', f.id, 'name', f.name, 'kind', f.kind, 'work_order_id', f.work_order_id, 'storage_path', f.storage_path)
    into v_payload from public.work_order_files f where f.id = v_row.original_record_id;
  end if;

  return jsonb_build_object(
    'registry', to_jsonb(v_row) - 'previous_amount',
    'original', coalesce(v_payload, jsonb_build_object('missing', true)),
    'original_missing', v_payload is null
  );
end;
$$;

create or replace function public.restore_recovery_record(
  p_registry_id uuid,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor public.profiles%rowtype;
  v_row public.recovery_registry%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_project public.projects%rowtype;
  v_owner public.profiles%rowtype;
begin
  v_actor := public.recovery_current_profile();
  select * into v_row from public.recovery_registry where id = p_registry_id for update;
  if not found or v_row.organization_id is distinct from v_actor.organization_id then
    raise exception 'Recovery record not found' using errcode = 'P0002';
  end if;
  if not public.can_restore_recovery_record(v_row.record_type) then
    raise exception 'You are not authorized to restore this record' using errcode = '42501';
  end if;
  if v_row.recovery_status = 'permanently_deleted' then
    raise exception 'This record was permanently deleted and cannot be restored' using errcode = '22023';
  end if;
  if v_row.recovery_status = 'restored' then
    return jsonb_build_object('ok', true, 'already_restored', true, 'id', v_row.original_record_id);
  end if;

  perform pg_advisory_xact_lock(hashtext('restore_recovery:' || v_row.id::text));

  if v_row.record_type = 'project_payment' then
    perform public.restore_project_payment(v_row.original_record_id, null, v_note);
  elsif v_row.record_type = 'project_receipt' then
    if v_actor.role <> 'admin' then
      raise exception 'Only an admin can restore financial receipts' using errcode = '42501';
    end if;
    update public.project_receipts
    set status = 'active', voided_at = null, voided_by = null, updated_by = v_actor.id, updated_at = now()
    where id = v_row.original_record_id and organization_id = v_actor.organization_id and status = 'void';
    insert into public.project_payment_audit (
      organization_id, project_id, receipt_id, entity_type, field_name, old_value, new_value, changed_by
    )
    select organization_id, project_id, id, 'receipt', 'status', 'void', 'active', v_actor.id
    from public.project_receipts where id = v_row.original_record_id;
  elsif v_row.record_type in ('document', 'project_photo', 'client_document', 'client_photo') then
    if v_row.project_id is not null then
      select * into v_project from public.projects where id = v_row.project_id;
      if not found then
        raise exception 'The original project is missing. Administrative review is required.' using errcode = 'P0001';
      end if;
      if v_project.archived_at is not null then
        update public.recovery_registry set recovery_status = 'blocked_review', updated_at = now() where id = v_row.id;
        raise exception 'Restore the archived project before restoring this file.' using errcode = 'P0001';
      end if;
    end if;
    update public.documents
    set recovered_at = null, recovered_by = null, recovery_reason = null, updated_at = now()
    where id = v_row.original_record_id and organization_id = v_actor.organization_id;
    if not found then
      raise exception 'Original document is no longer available' using errcode = 'P0002';
    end if;
  elsif v_row.record_type = 'certification' then
    select * into v_owner from public.profiles where id = (v_row.metadata->>'profile_id')::uuid;
    update public.certifications
    set recovered_at = null, recovered_by = null, recovery_reason = null, updated_at = now()
    where id = v_row.original_record_id;
    update public.documents
    set recovered_at = null, recovered_by = null, recovery_reason = null
    where storage_path = v_row.metadata->>'document_url'
      and organization_id = v_actor.organization_id;
  elsif v_row.record_type = 'project' then
    update public.projects set archived_at = null where id = v_row.original_record_id and organization_id = v_actor.organization_id;
  elsif v_row.record_type = 'profile' then
    -- Restoring a profile record does not silently reactivate a terminated or revoked account.
    update public.profiles
    set archived_at = null,
        is_active = (approval_status = 'approved')
    where id = v_row.original_record_id and organization_id = v_actor.organization_id;
  elsif v_row.record_type = 'material_finish' then
    update public.project_material_finishes set archived_at = null where id = v_row.original_record_id;
  elsif v_row.record_type = 'material_finish_photo' then
    if exists (
      select 1 from public.project_material_finishes m
      where m.id = (v_row.metadata->>'material_finish_id')::uuid and m.archived_at is not null
    ) then
      update public.recovery_registry set recovery_status = 'blocked_review', updated_at = now() where id = v_row.id;
      raise exception 'Restore the archived material record before restoring this photo.' using errcode = 'P0001';
    end if;
    update public.project_material_finish_photos
    set recovered_at = null, recovered_by = null, recovery_reason = null
    where id = v_row.original_record_id;
  elsif v_row.record_type = 'nearby_saved_place' then
    update public.nearby_saved_places set archived_at = null where id = v_row.original_record_id;
  elsif v_row.record_type = 'work_schedule_entry' then
    if exists (
      select 1 from public.projects p
      join public.work_schedule_entries e on e.project_id = p.id
      where e.id = v_row.original_record_id and p.archived_at is not null
    ) then
      raise exception 'Restore the archived project before restoring this schedule entry.' using errcode = 'P0001';
    end if;
    update public.work_schedule_entries
    set recovered_at = null, recovered_by = null, recovery_reason = null
    where id = v_row.original_record_id;
  elsif v_row.record_type = 'work_order_file' then
    update public.work_order_files
    set recovered_at = null, recovered_by = null, recovery_reason = null
    where id = v_row.original_record_id;
  elsif v_row.record_type = 'subcontractor_requirement' then
    update public.subcontractor_requirements
    set recovered_at = null, recovered_by = null, recovery_reason = null
    where id = v_row.original_record_id;
  else
    raise exception 'Unsupported recovery record type' using errcode = '22023';
  end if;

  update public.recovery_registry
  set recovery_status = 'restored',
      restored_by = v_actor.id,
      restored_at = now(),
      restoration_note = v_note,
      updated_at = now()
  where id = v_row.id;

  perform public.recovery_log_event(
    v_row.organization_id, v_actor.id, v_row.record_type, v_row.original_record_id, 'restored_from_recovery',
    jsonb_build_object('registry_id', v_row.id, 'note', v_note)
  );

  return jsonb_build_object('ok', true, 'id', v_row.original_record_id, 'record_type', v_row.record_type);
end;
$$;

create or replace function public.recovery_storage_path_still_referenced(p_path text, p_except_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (select 1 from public.documents d where d.storage_path = p_path and d.id is distinct from p_except_id)
    or exists (select 1 from public.project_material_finish_photos p where p.storage_path = p_path and p.id is distinct from p_except_id)
    or exists (select 1 from public.work_order_files f where f.storage_path = p_path and f.id is distinct from p_except_id)
    or exists (select 1 from public.certifications c where c.document_url = p_path and c.id is distinct from p_except_id)
    or exists (select 1 from public.project_payments p where p.proof_storage_path = p_path)
    or exists (select 1 from public.project_receipts r where r.proof_storage_path = p_path)
    or exists (select 1 from public.project_notes n where n.photo_path = p_path);
$$;

create or replace function public.permanently_delete_recovery_record(
  p_registry_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor public.profiles%rowtype;
  v_row public.recovery_registry%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_path text;
  v_bucket text;
  v_unshared boolean := false;
begin
  v_actor := public.recovery_current_profile();
  if not public.can_permanently_delete_recovery() then
    raise exception 'You are not authorized to permanently delete recovery records' using errcode = '42501';
  end if;
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'A permanent deletion reason is required' using errcode = '22023';
  end if;

  select * into v_row from public.recovery_registry where id = p_registry_id for update;
  if not found or v_row.organization_id is distinct from v_actor.organization_id then
    raise exception 'Recovery record not found' using errcode = 'P0002';
  end if;
  if v_row.recovery_status = 'permanently_deleted' then
    return jsonb_build_object('ok', true, 'already_deleted', true);
  end if;
  if v_row.recovery_status = 'restored' then
    raise exception 'Restored records must be removed again before permanent deletion' using errcode = '22023';
  end if;
  if v_row.protection_classification <> 'standard' then
    raise exception 'Protected records cannot be permanently deleted from Recovery Center' using errcode = '42501';
  end if;
  if v_row.record_type in ('project_payment', 'project_receipt', 'certification', 'profile', 'project') then
    raise exception 'This record type is not eligible for permanent deletion' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('permanent_delete_recovery:' || v_row.id::text));
  perform set_config('app.allow_recovery_permanent_delete', 'on', true);

  if v_row.record_type in ('document', 'project_photo', 'client_document', 'client_photo') then
    select storage_path into v_path from public.documents where id = v_row.original_record_id;
    delete from public.documents where id = v_row.original_record_id and recovered_at is not null;
  elsif v_row.record_type = 'material_finish_photo' then
    select storage_path into v_path from public.project_material_finish_photos where id = v_row.original_record_id;
    delete from public.project_material_finish_photos where id = v_row.original_record_id and recovered_at is not null;
  elsif v_row.record_type = 'work_order_file' then
    select storage_path into v_path from public.work_order_files where id = v_row.original_record_id;
    delete from public.work_order_files where id = v_row.original_record_id and recovered_at is not null;
  elsif v_row.record_type = 'work_schedule_entry' then
    delete from public.work_schedule_entries where id = v_row.original_record_id and recovered_at is not null;
  elsif v_row.record_type = 'subcontractor_requirement' then
    delete from public.subcontractor_requirements where id = v_row.original_record_id and recovered_at is not null;
  elsif v_row.record_type = 'nearby_saved_place' then
    delete from public.nearby_saved_places where id = v_row.original_record_id and archived_at is not null;
  elsif v_row.record_type = 'material_finish' then
    if exists (
      select 1 from public.project_material_finish_photos p
      where p.material_finish_id = v_row.original_record_id
    ) then
      raise exception 'Remove or permanently delete related photos before deleting this material record' using errcode = 'P0001';
    end if;
    delete from public.project_material_finishes where id = v_row.original_record_id and archived_at is not null;
  else
    raise exception 'This record type is not eligible for permanent deletion' using errcode = '42501';
  end if;

  -- Storage objects must be removed through the Storage API, not SQL.
  if v_path is not null then
    select o.bucket_id into v_bucket
    from storage.objects o
    where o.name = v_path
      and o.bucket_id in ('documents', 'project-files', 'work-order-files')
    order by o.created_at desc
    limit 1;
    v_unshared := not public.recovery_storage_path_still_referenced(v_path, v_row.original_record_id);
  end if;

  update public.recovery_registry
  set recovery_status = 'permanently_deleted',
      permanently_deleted_by = v_actor.id,
      permanently_deleted_at = now(),
      permanent_delete_reason = v_reason,
      display_title = coalesce(display_title, 'Deleted record'),
      metadata = jsonb_build_object('audit_only', true, 'record_type', v_row.record_type),
      previous_amount = null,
      updated_at = now()
  where id = v_row.id;

  perform public.recovery_log_event(
    v_row.organization_id, v_actor.id, v_row.record_type, v_row.original_record_id, 'permanently_deleted',
    jsonb_build_object('registry_id', v_row.id, 'reason', v_reason)
  );

  return jsonb_build_object(
    'ok', true,
    'id', v_row.original_record_id,
    'storage_removed', false,
    'storage_path', case when v_unshared then v_path else null end,
    'storage_bucket', case when v_unshared then v_bucket else null end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Preserve existing module functions with recoverable behavior
-- ---------------------------------------------------------------------------
create or replace function public.remove_certification(p_certification_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  v_result := public.recover_record('certification', p_certification_id, 'Certification removed');
  return v_result->>'document_url';
end;
$$;

create or replace function public.review_document_delete(
  p_request_id uuid,
  p_approve boolean,
  p_review_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.document_delete_requests%rowtype;
  v_doc public.documents%rowtype;
  v_cert public.certifications%rowtype;
  v_status text;
  v_note text := nullif(left(btrim(coalesce(p_review_note, '')), 500), '');
  v_title text;
  v_message text;
  v_route text;
  v_kind text;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'Only an admin can approve document deletion' using errcode = '42501';
  end if;

  select * into v_req from public.document_delete_requests where id = p_request_id for update;
  if not found then
    raise exception 'Delete request not found' using errcode = '42501';
  end if;
  if not public.same_organization(v_req.organization_id) then
    raise exception 'Delete request not found' using errcode = '42501';
  end if;
  if v_req.status is distinct from 'pending' then
    raise exception 'This delete request was already reviewed' using errcode = '22023';
  end if;

  v_status := case when p_approve then 'approved' else 'denied' end;
  v_kind := case when v_req.certification_id is not null then 'certification' else 'document' end;

  if v_req.document_id is not null then
    select * into v_doc from public.documents where id = v_req.document_id;
  end if;
  if v_req.certification_id is not null then
    select * into v_cert from public.certifications where id = v_req.certification_id;
  end if;

  if p_approve and v_doc.id is not null then
    perform public.recover_document_row(v_doc.id, coalesce(v_req.reason, 'Approved delete request'));
  end if;

  if p_approve and v_cert.id is not null then
    perform public.remove_certification(v_cert.id);
  end if;

  update public.document_delete_requests
  set
    status = v_status,
    reviewed_by = v_uid,
    reviewed_at = now(),
    review_note = v_note,
    document_id = case when p_approve then null else document_id end,
    certification_id = case when p_approve then null else certification_id end
  where id = v_req.id;

  update public.notifications
  set
    is_read = true,
    read_at = coalesce(read_at, now()),
    review_status = 'resolved'::public.attention_review_status,
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('status', v_status)
  where entity_type = 'document_delete_request'
    and entity_id = v_req.id;

  v_route := case
    when v_kind = 'certification' then '/certifications'
    when v_doc.project_id is not null then '/documents'
    else '/certifications'
  end;
  v_title := case
    when p_approve then 'Delete request approved'
    else 'Delete request denied'
  end;
  v_message := case
    when p_approve then
      'Admin approved removing "' || left(v_req.document_name, 80) || '". The record is in Recovery Center.'
    else
      'Admin denied deleting "' || left(v_req.document_name, 80) || '". It is still available.'
  end;
  if v_note is not null then
    v_message := v_message || ' Note: ' || v_note;
  end if;

  insert into public.notifications (
    organization_id, recipient_id, actor_id, project_id,
    entity_type, entity_id, relevance, priority,
    title, message, preview_text, link, destination_route,
    review_status, metadata
  ) values (
    v_req.organization_id,
    v_req.requested_by,
    v_uid,
    v_doc.project_id,
    'document_delete_request',
    v_req.id,
    'mentioned'::public.notification_relevance,
    public.relevance_priority('mentioned'),
    v_title,
    v_message,
    v_message,
    v_route,
    v_route,
    'none'::public.attention_review_status,
    jsonb_build_object(
      'request_id', v_req.id,
      'target', v_kind,
      'document_name', v_req.document_name,
      'reason', v_req.reason,
      'status', v_status
    )
  );

  return jsonb_build_object('status', v_status, 'request_id', v_req.id, 'target', v_kind);
end;
$$;

create or replace function public.delete_work_schedule_entry(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
  v_entry public.work_schedule_entries%rowtype;
  v_project_name text;
  v_ids uuid[];
begin
  if v_uid is null or not public.is_work_schedule_manager() then
    raise exception 'Only management can manage the work schedule' using errcode = '42501';
  end if;

  select pr.organization_id into v_org from public.profiles pr where pr.id = v_uid;
  select * into v_entry from public.work_schedule_entries we where we.id = p_id for update;
  if not found or v_entry.organization_id is distinct from v_org then
    raise exception 'Schedule entry not found';
  end if;

  select pj.name into v_project_name from public.projects pj where pj.id = v_entry.project_id;
  select coalesce(array_agg(wa.profile_id), '{}'::uuid[])
  into v_ids
  from public.work_schedule_assignees wa
  where wa.entry_id = p_id;

  if v_entry.recovered_at is null then
    update public.work_schedule_entries
    set recovered_at = now(), recovered_by = v_uid, recovery_reason = 'Schedule entry removed'
    where id = p_id
    returning * into v_entry;
  end if;

  perform public.recovery_upsert_entry(
    v_entry.organization_id, v_entry.project_id, v_entry.id, 'work_schedule_entry', 'work_schedule', 'remove',
    v_uid, v_entry.recovered_at, v_entry.recovery_reason, 'recoverable', 'standard',
    'project_management', v_entry.task, 'Work Schedule', null,
    jsonb_build_object('work_date', v_entry.work_date, 'project_name', v_project_name)
  );

  perform public.notify_work_schedule(
    v_org, v_ids, v_uid, v_entry.project_id, p_id,
    'Work Schedule Cancelled',
    'Your work for ' || coalesce(v_project_name, 'a project') || ' on '
      || to_char(v_entry.work_date + v_entry.start_time, 'FMDay, FMMon FMDD "at" FMHH12:MI AM')
      || ' was cancelled.'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Archive / void registration triggers for existing workflows
-- ---------------------------------------------------------------------------
create or replace function public.recovery_register_archive_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := tg_argv[0];
  v_module text := tg_argv[1];
  v_department text := tg_argv[2];
  v_title text;
  v_org uuid;
  v_project uuid;
  v_action text;
  v_protection text := 'standard';
begin
  if tg_table_name = 'projects' then
    v_title := new.name; v_org := new.organization_id; v_project := new.id; v_protection := 'protected_historical';
  elsif tg_table_name = 'profiles' then
    v_title := btrim(coalesce(new.first_name, '') || ' ' || coalesce(new.last_name, ''));
    v_org := new.organization_id; v_protection := 'protected_historical';
    v_department := case
      when new.role = 'client' then 'client_portal'
      when new.role = 'subcontractor' then 'subcontractors'
      else 'workforce'
    end;
    v_module := v_department;
  elsif tg_table_name = 'project_material_finishes' then
    v_title := coalesce(new.product_name, new.room_location); v_org := new.organization_id; v_project := new.project_id;
  elsif tg_table_name = 'nearby_saved_places' then
    v_title := new.business_name; v_org := new.organization_id;
  else
    return new;
  end if;

  if new.archived_at is not null and old.archived_at is null then
    v_action := case when tg_table_name = 'profiles' then 'deactivate' else 'archive' end;
    perform public.recovery_upsert_entry(
      v_org, v_project, new.id, v_type, v_module, v_action,
      auth.uid(), new.archived_at, null, 'recoverable', v_protection,
      v_department, v_title, initcap(replace(v_department, '_', ' ')), null, '{}'::jsonb
    );
  elsif new.archived_at is null and old.archived_at is not null then
    update public.recovery_registry
    set recovery_status = 'restored', restored_by = auth.uid(), restored_at = now(), updated_at = now()
    where organization_id = v_org and record_type = v_type and original_record_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists projects_recovery_archive on public.projects;
create trigger projects_recovery_archive
  after update of archived_at on public.projects
  for each row execute function public.recovery_register_archive_change('project', 'project_management', 'project_management');

drop trigger if exists profiles_recovery_archive on public.profiles;
create trigger profiles_recovery_archive
  after update of archived_at on public.profiles
  for each row execute function public.recovery_register_archive_change('profile', 'workforce', 'workforce');

drop trigger if exists material_finishes_recovery_archive on public.project_material_finishes;
create trigger material_finishes_recovery_archive
  after update of archived_at on public.project_material_finishes
  for each row execute function public.recovery_register_archive_change('material_finish', 'project_management', 'project_management');

drop trigger if exists nearby_recovery_archive on public.nearby_saved_places;
create trigger nearby_recovery_archive
  after update of archived_at on public.nearby_saved_places
  for each row execute function public.recovery_register_archive_change('nearby_saved_place', 'nearby_finder', 'nearby_finder');

create or replace function public.recovery_register_receipt_void()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'void' and old.status is distinct from 'void' then
    perform public.recovery_upsert_entry(
      new.organization_id, new.project_id, new.id, 'project_receipt', 'project_finance', 'void',
      coalesce(new.voided_by, auth.uid()), coalesce(new.voided_at, now()), null, 'recoverable',
      'protected_financial', 'project_finance', coalesce(new.receipt_number, 'Receipt'),
      'Project receipts', old.status,
      jsonb_build_object('amount', new.amount, 'proof_storage_path', new.proof_storage_path)
    );
  elsif new.status <> 'void' and old.status = 'void' then
    update public.recovery_registry
    set recovery_status = 'restored', restored_by = auth.uid(), restored_at = now(), updated_at = now()
    where organization_id = new.organization_id and record_type = 'project_receipt' and original_record_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists project_receipts_recovery_void on public.project_receipts;
create trigger project_receipts_recovery_void
  after update of status on public.project_receipts
  for each row execute function public.recovery_register_receipt_void();

-- Keep Phase 1 payment registry rows labeled for the universal UI.
update public.recovery_registry
set department = coalesce(department, 'project_finance'),
    display_title = coalesce(display_title, metadata->>'label', 'Project payment'),
    original_location = coalesce(original_location, 'Project finances')
where record_type = 'project_payment';

-- ---------------------------------------------------------------------------
-- 10. Historical discoverability (idempotent; does not restore or change balances)
-- ---------------------------------------------------------------------------
create or replace function public.register_historical_recovery_records()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor public.profiles%rowtype;
  v_count integer := 0;
  v_project public.projects%rowtype;
  v_profile public.profiles%rowtype;
  v_finish public.project_material_finishes%rowtype;
  v_place public.nearby_saved_places%rowtype;
  v_receipt public.project_receipts%rowtype;
begin
  v_actor := public.recovery_require_management();
  if v_actor.role <> 'admin' then
    raise exception 'Only an admin can register historical recovery records' using errcode = '42501';
  end if;

  v_count := v_count + public.register_historical_voided_payments();

  for v_receipt in
    select * from public.project_receipts
    where organization_id = v_actor.organization_id and status = 'void'
  loop
    perform public.recovery_upsert_entry(
      v_receipt.organization_id, v_receipt.project_id, v_receipt.id, 'project_receipt', 'project_finance', 'void',
      v_receipt.voided_by, v_receipt.voided_at, null, 'recoverable', 'protected_financial',
      'project_finance', coalesce(v_receipt.receipt_number, 'Receipt'), 'Project receipts', 'active',
      jsonb_build_object('amount', v_receipt.amount, 'historical', true)
    );
    v_count := v_count + 1;
  end loop;

  for v_project in
    select * from public.projects
    where organization_id = v_actor.organization_id and archived_at is not null
  loop
    perform public.recovery_upsert_entry(
      v_project.organization_id, v_project.id, v_project.id, 'project', 'project_management', 'archive',
      null, v_project.archived_at, null, 'recoverable', 'protected_historical',
      'project_management', v_project.name, 'Projects', v_project.status::text,
      jsonb_build_object('historical', true)
    );
    v_count := v_count + 1;
  end loop;

  for v_profile in
    select * from public.profiles
    where organization_id = v_actor.organization_id and archived_at is not null
  loop
    perform public.recovery_upsert_entry(
      v_profile.organization_id, null, v_profile.id, 'profile',
      case when v_profile.role = 'client' then 'client_portal' when v_profile.role = 'subcontractor' then 'subcontractors' else 'workforce' end,
      'deactivate', null, v_profile.archived_at, null, 'recoverable', 'protected_historical',
      case when v_profile.role = 'client' then 'client_portal' when v_profile.role = 'subcontractor' then 'subcontractors' else 'workforce' end,
      btrim(coalesce(v_profile.first_name, '') || ' ' || coalesce(v_profile.last_name, '')),
      'People', v_profile.role, jsonb_build_object('historical', true, 'role', v_profile.role)
    );
    v_count := v_count + 1;
  end loop;

  for v_finish in
    select * from public.project_material_finishes
    where organization_id = v_actor.organization_id and archived_at is not null
  loop
    perform public.recovery_upsert_entry(
      v_finish.organization_id, v_finish.project_id, v_finish.id, 'material_finish', 'project_management', 'archive',
      null, v_finish.archived_at, null, 'recoverable', 'standard',
      'project_management', coalesce(v_finish.product_name, v_finish.room_location), 'Materials & Finishes', null,
      jsonb_build_object('historical', true)
    );
    v_count := v_count + 1;
  end loop;

  for v_place in
    select * from public.nearby_saved_places
    where organization_id = v_actor.organization_id and archived_at is not null
  loop
    perform public.recovery_upsert_entry(
      v_place.organization_id, null, v_place.id, 'nearby_saved_place', 'nearby_finder', 'archive',
      null, v_place.archived_at, null, 'recoverable', 'standard',
      'nearby_finder', v_place.business_name, 'Nearby Finder', null,
      jsonb_build_object('historical', true)
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

create or replace function public.set_recovery_administrator_access(
  p_profile_id uuid,
  p_can_restore boolean,
  p_can_permanent_delete boolean
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor public.profiles%rowtype;
  v_target public.profiles%rowtype;
begin
  v_actor := public.recovery_require_management();
  if v_actor.role <> 'admin' then
    raise exception 'Only an admin can assign Recovery Center authorization' using errcode = '42501';
  end if;
  select * into v_target from public.profiles where id = p_profile_id for update;
  if not found or v_target.organization_id is distinct from v_actor.organization_id then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;
  if v_target.role not in ('admin', 'project_manager') then
    raise exception 'Recovery Center authorization is limited to management accounts' using errcode = '22023';
  end if;
  update public.profiles
  set recovery_can_restore = coalesce(p_can_restore, false),
      recovery_can_permanent_delete = coalesce(p_can_permanent_delete, false),
      updated_at = now()
  where id = v_target.id
  returning * into v_target;
  return v_target;
end;
$$;

-- ---------------------------------------------------------------------------
-- 11. Active-view helpers used by security-definer readers
-- ---------------------------------------------------------------------------
create or replace function public.get_my_work_schedule(p_from date, p_to date)
returns table (
  entry_id uuid,
  work_date date,
  start_time time,
  end_time time,
  task text,
  notes text,
  project_id uuid,
  project_name text,
  project_address text,
  project_latitude double precision,
  project_longitude double precision,
  client_name text,
  client_phone text,
  crew text[],
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    e.id,
    e.work_date,
    e.start_time,
    e.end_time,
    e.task,
    e.notes,
    p.id,
    p.name,
    coalesce(nullif(btrim(p.job_site_address), ''), nullif(btrim(p.location), '')),
    case when p.location_verification_status = 'verified' then p.latitude end,
    case when p.location_verification_status = 'verified' then p.longitude end,
    cl.client_name,
    cl.client_phone,
    coalesce(cr.names, '{}'::text[]),
    e.updated_at
  from public.work_schedule_entries e
  join public.work_schedule_assignees me
    on me.entry_id = e.id
   and me.profile_id = auth.uid()
  join public.projects p on p.id = e.project_id
  join public.profiles viewer on viewer.id = auth.uid()
  left join lateral public.resolve_project_client(p.id) cl on true
  left join lateral (
    select array_agg(
      btrim(cm.first_name)
        || case
          when nullif(btrim(coalesce(cm.last_name, '')), '') is null then ''
          else ' ' || upper(left(btrim(cm.last_name), 1)) || '.'
        end
      order by cm.first_name, cm.last_name
    ) as names
    from public.work_schedule_assignees ca
    join public.profiles cm on cm.id = ca.profile_id
    where ca.entry_id = e.id
      and ca.profile_id <> auth.uid()
      and cm.archived_at is null
      and nullif(btrim(coalesce(cm.first_name, '')), '') is not null
  ) cr on true
  where public.is_work_schedule_viewer()
    and p_from is not null
    and p_to is not null
    and p_to >= p_from
    and p_to - p_from <= 62
    and e.organization_id = viewer.organization_id
    and e.work_date between p_from and p_to
    and e.recovered_at is null
    and p.archived_at is null
    and exists (
      select 1 from public.project_assignments pa
      where pa.project_id = e.project_id
        and pa.profile_id = auth.uid()
        and pa.is_active = true
    )
  order by e.work_date, e.start_time, p.name;
$$;

create or replace function public.subcontractor_requirement_items(p_profile_id uuid)
returns table (
  requirement_key text,
  requirement_id uuid,
  label text,
  required boolean,
  needs_expiration boolean,
  expiration_optional boolean,
  counts_toward_ready boolean,
  sort_order integer,
  status text,
  document_id uuid,
  document_name text,
  kind_label text,
  submitted_at timestamptz,
  expires_on date,
  review_note text,
  reviewed_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with target as (
    select p.id
    from public.profiles p
    where p.id = p_profile_id
      and p.role = 'subcontractor'
      and public.is_approved_user()
      and (p.id = auth.uid() or (public.has_management_role() and public.same_organization(p.organization_id)))
  ),
  reqs as (
    select c.requirement_key, null::uuid as requirement_id, c.label,
      coalesce(r.required, c.default_required) as required,
      c.needs_expiration, c.expiration_optional, c.counts_toward_ready, c.sort_order
    from target t
    cross join public.subcontractor_requirement_catalog() c
    left join public.subcontractor_requirements r
      on r.profile_id = t.id and r.requirement_key = c.requirement_key and r.recovered_at is null
    where c.requirement_key <> 'other'
      and (c.requirement_key <> 'payment_ach' or t.id = auth.uid() or public.is_admin())
    union all
    select 'other', r.id, r.custom_label, r.required, r.needs_expiration, not r.needs_expiration, true, 100
    from target t
    join public.subcontractor_requirements r on r.profile_id = t.id and r.requirement_key = 'other' and r.recovered_at is null
  ),
  docs as (
    select d.*
    from public.documents d
    join target t on d.owner_id = t.id
    where d.requirement_key is not null
      and d.recovered_at is null
  )
  select
    q.requirement_key, q.requirement_id, q.label, q.required, q.needs_expiration, q.expiration_optional,
    q.counts_toward_ready, q.sort_order,
    case
      when q.requirement_key = 'trade_license' and exists (
        select 1 from docs d
        where d.requirement_key = 'trade_license' and d.review_status = 'approved'
          and (d.expires_on is null or d.expires_on >= current_date)
      ) then 'approved'
      when latest.id is null then 'missing'
      when latest.review_status = 'rejected' then 'rejected'
      when latest.review_status = 'approved' and latest.expires_on is not null and latest.expires_on < current_date then 'expired'
      when latest.review_status = 'approved' then 'approved'
      else 'submitted'
    end,
    latest.id, latest.name, latest.kind_label, latest.created_at, latest.expires_on, latest.review_note, latest.reviewed_at
  from reqs q
  left join lateral (
    select d.*
    from docs d
    where d.requirement_key = q.requirement_key
      and (q.requirement_id is null or d.requirement_id = q.requirement_id)
    order by d.created_at desc
    limit 1
  ) latest on true
  order by q.sort_order, q.label;
$$;

create or replace function public.update_work_order_status(p_work_order_id uuid, p_action text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.work_orders%rowtype;
  v_me public.profiles%rowtype;
  v_next text;
  v_ready text;
  v_name text;
begin
  select * into v_row from public.work_orders where id = p_work_order_id for update;
  if not found or not public.can_access_work_order(p_work_order_id) then
    raise exception 'Work order not found' using errcode = '42501';
  end if;
  select * into v_me from public.profiles where id = auth.uid();

  if p_action = 'close' then
    if not public.can_manage_work_order(p_work_order_id) then
      raise exception 'Only management can close a work order' using errcode = '42501';
    end if;
    if v_row.status = 'closed' then
      raise exception 'This work order is already closed' using errcode = '22023';
    end if;
    update public.work_orders set status = 'closed', closed_at = now() where id = v_row.id;
    update public.work_order_offers set status = 'closed', responded_at = now()
      where work_order_id = v_row.id and status = 'pending';
    if v_row.subcontractor_id is not null then
      insert into public.notifications (organization_id, recipient_id, title, message, link, entity_type, entity_id)
      values (v_row.organization_id, v_row.subcontractor_id, 'Work Order closed',
        'WO-' || v_row.work_order_number || ' · ' || v_row.title || ' was closed by Tamay.',
        '/work-orders/' || v_row.id, 'work_order', v_row.id);
    end if;
    return 'closed';
  end if;

  if v_row.subcontractor_id is distinct from auth.uid() then
    raise exception 'Only the assigned subcontractor can update this work order' using errcode = '42501';
  end if;

  if p_action = 'start' and v_row.status = 'accepted' then
    if to_regprocedure('public.subcontractor_readiness(uuid[])') is not null then
      select r.status into v_ready from public.subcontractor_readiness(array[auth.uid()]) r;
      if v_ready is distinct from 'ready' then
        raise exception 'Complete your setup before starting work' using errcode = '42501';
      end if;
    end if;
    if v_row.insurance_required and not exists (
      select 1 from public.work_order_files f
      where f.work_order_id = v_row.id and f.kind = 'subcontractor_document' and f.category = 'insurance'
        and f.review_status = 'approved'
        and f.recovered_at is null
    ) then
      raise exception 'Tamay must approve your insurance certificate for this work order before you start' using errcode = '42501';
    end if;
    v_next := 'in_progress';
    update public.work_orders set status = v_next, started_at = now() where id = v_row.id;
  elsif p_action = 'complete' and v_row.status = 'in_progress' then
    v_next := 'work_completed';
    update public.work_orders set status = v_next, completed_at = now() where id = v_row.id;
    v_name := coalesce(nullif(btrim(v_me.company_name), ''), btrim(v_me.first_name || ' ' || v_me.last_name));
    insert into public.notifications (organization_id, recipient_id, title, message, link, entity_type, entity_id)
    select v_row.organization_id, p.id, 'Work order completed',
      v_name || ' marked WO-' || v_row.work_order_number || ' · ' || v_row.title || ' completed.',
      '/work-orders/' || v_row.id, 'work_order', v_row.id
    from public.profiles p
    where p.organization_id = v_row.organization_id and p.role in ('admin', 'project_manager')
      and p.approval_status = 'approved' and p.is_active and p.archived_at is null;
  else
    raise exception 'This action is not available for a % work order', replace(v_row.status, '_', ' ') using errcode = '22023';
  end if;
  return v_next;
end;
$$;

create or replace function public.admin_hard_delete_project(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project public.projects%rowtype;
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.has_management_role() then
    raise exception 'Not allowed to permanently delete projects';
  end if;

  select * into v_project from public.projects where id = p_project_id;
  if not found then
    raise exception 'Project not found';
  end if;

  if exists (
    select 1 from public.project_payments p
    where p.project_id = p_project_id
      and (p.status in ('paid', 'partial', 'void') or coalesce(p.actual_amount, 0) > 0 or p.proof_storage_path is not null)
  ) or exists (
    select 1 from public.project_receipts r where r.project_id = p_project_id
  ) then
    raise exception 'This project has protected financial history. Archive it instead of permanently deleting it.'
      using errcode = '42501';
  end if;

  perform set_config('app.allow_project_hard_delete', 'on', true);
  delete from public.projects where id = p_project_id;

  if v_project.organization_id is not null then
    insert into public.activity_log (
      organization_id, actor_id, entity_type, entity_id, action, metadata
    ) values (
      v_project.organization_id, v_actor, 'project', p_project_id, 'hard_deleted_project',
      jsonb_build_object('name', v_project.name, 'status', v_project.status, 'archived_at', v_project.archived_at, 'warranty_ends_on', v_project.warranty_ends_on)
    );
  end if;

  return jsonb_build_object('ok', true, 'id', p_project_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 12. Grants
-- ---------------------------------------------------------------------------
revoke all on function public.enforce_recovery_admin_flag_writes() from public, anon, authenticated;
revoke all on function public.recovery_current_profile() from public, anon, authenticated;
revoke all on function public.recovery_upsert_entry(uuid, uuid, uuid, text, text, text, uuid, timestamptz, text, text, text, text, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.recovery_log_event(uuid, uuid, text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.document_recovery_type(public.documents) from public, anon, authenticated;
revoke all on function public.document_protection(public.documents) from public, anon, authenticated;
revoke all on function public.recover_document_row(uuid, text) from public, anon, authenticated;
revoke all on function public.prevent_direct_recoverable_delete() from public, anon, authenticated;
revoke all on function public.recovery_register_archive_change() from public, anon, authenticated;
revoke all on function public.recovery_register_receipt_void() from public, anon, authenticated;
revoke all on function public.recovery_storage_path_still_referenced(text, uuid) from public, anon, authenticated;

revoke all on function public.can_view_recovery_center() from public, anon;
revoke all on function public.can_restore_recovery_record(text) from public, anon;
revoke all on function public.can_permanently_delete_recovery() from public, anon;
revoke all on function public.recovery_row_visible_in_active_view(timestamptz) from public, anon;
revoke all on function public.storage_path_recovered_from_current_user(text) from public, anon;
revoke all on function public.recover_record(text, uuid, text) from public, anon;
revoke all on function public.inspect_recovery_record(uuid) from public, anon;
revoke all on function public.restore_recovery_record(uuid, text) from public, anon;
revoke all on function public.permanently_delete_recovery_record(uuid, text) from public, anon;
revoke all on function public.register_historical_recovery_records() from public, anon;
revoke all on function public.set_recovery_administrator_access(uuid, boolean, boolean) from public, anon;

grant execute on function public.can_view_recovery_center() to authenticated;
grant execute on function public.can_restore_recovery_record(text) to authenticated;
grant execute on function public.can_permanently_delete_recovery() to authenticated;
grant execute on function public.storage_path_recovered_from_current_user(text) to authenticated;
grant execute on function public.recover_record(text, uuid, text) to authenticated;
grant execute on function public.inspect_recovery_record(uuid) to authenticated;
grant execute on function public.restore_recovery_record(uuid, text) to authenticated;
grant execute on function public.permanently_delete_recovery_record(uuid, text) to authenticated;
grant execute on function public.register_historical_recovery_records() to authenticated;
grant execute on function public.set_recovery_administrator_access(uuid, boolean, boolean) to authenticated;
grant execute on function public.remove_certification(uuid) to authenticated;
grant execute on function public.review_document_delete(uuid, boolean, text) to authenticated;
grant execute on function public.delete_work_schedule_entry(uuid) to authenticated;
grant execute on function public.get_my_work_schedule(date, date) to authenticated;
grant execute on function public.subcontractor_requirement_items(uuid) to authenticated;
grant execute on function public.update_work_order_status(uuid, text) to authenticated;
grant execute on function public.admin_hard_delete_project(uuid) to authenticated;

drop function if exists public.list_profiles(uuid[], text[], text, boolean, text);

create function public.list_profiles(
  p_ids uuid[] default null,
  p_roles text[] default null,
  p_search text default null,
  p_include_archived boolean default false,
  p_approval_status text default null
)
returns table (
  id uuid,
  organization_id uuid,
  email text,
  first_name text,
  last_name text,
  phone text,
  role text,
  approval_status public.approval_status,
  is_active boolean,
  avatar_url text,
  "position" text,
  hire_date date,
  emergency_contact_name text,
  emergency_contact_phone text,
  internal_notes text,
  company_name text,
  trade_specialization text,
  insurance_info text,
  license_info text,
  archived_at timestamptz,
  granted_pages text[],
  recovery_can_restore boolean,
  recovery_can_permanent_delete boolean,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  with visible as (
    select p.id, p.organization_id, p.first_name, p.last_name, p.role, p.approval_status, p.is_active,
      p.avatar_url, p.position, p.company_name, p.trade_specialization, p.archived_at, p.granted_pages,
      p.recovery_can_restore, p.recovery_can_permanent_delete,
      p.created_at, p.updated_at
    from public.profiles p
    where (p_ids is null or p.id = any (p_ids))
      and (p_roles is null or p.role = any (p_roles))
      and (p_include_archived or p.archived_at is null)
      and (p_approval_status is null or p.approval_status::text = p_approval_status)
  ),
  private as (
    select * from public.profile_private_fields(array(select v.id from visible v))
  )
  select
    v.id, v.organization_id, x.email, v.first_name, v.last_name, x.phone, v.role, v.approval_status,
    v.is_active, v.avatar_url, v.position, x.hire_date, x.emergency_contact_name, x.emergency_contact_phone,
    x.internal_notes, v.company_name, v.trade_specialization, x.insurance_info, x.license_info,
    v.archived_at, v.granted_pages, v.recovery_can_restore, v.recovery_can_permanent_delete,
    v.created_at, v.updated_at
  from visible v
  left join private x on x.profile_id = v.id
  where p_search is null
    or btrim(p_search) = ''
    or concat_ws(' ', v.first_name, v.last_name, v.company_name, x.email) ilike '%' || btrim(p_search) || '%'
  order by v.last_name, v.first_name;
$$;

revoke all on function public.list_profiles(uuid[], text[], text, boolean, text) from public, anon;
grant execute on function public.list_profiles(uuid[], text[], text, boolean, text) to authenticated;

select 'Universal Recovery Center installed' as status;
