-- Universal Recovery Center validation follow-up.
-- ADDITIVE to 20261224010000_recovery_center_phase1.sql and
-- 20261224020000_universal_recovery_center.sql.
-- Does not rewrite those reviewed files.
-- Does NOT apply to Development or Production until Carlos approves.

-- ---------------------------------------------------------------------------
-- 1. Certification proof replacement keeps previous saved evidence
-- ---------------------------------------------------------------------------
create or replace function public.document_protection(p_doc public.documents)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_doc.category = 'contract' then 'protected_contract'
    when p_doc.category in ('identification', 'certification') then 'protected_historical'
    else 'standard'
  end;
$$;

create or replace function public.set_certification_proof(
  p_certification_id uuid,
  p_storage_path text,
  p_file_name text,
  p_mime_type text default null,
  p_file_size bigint default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cert public.certifications%rowtype;
  v_uid uuid := auth.uid();
  v_old text;
  v_old_doc public.documents%rowtype;
  v_actor public.profiles%rowtype;
begin
  select * into v_cert from public.certifications where id = p_certification_id for update;
  if not found or not public.can_access_certification(v_cert.profile_id, v_cert.organization_id) then
    raise exception 'Certification not found' using errcode = '42501';
  end if;
  if v_cert.recovered_at is not null then
    raise exception 'Restore this certification from Recovery Center before replacing its proof' using errcode = '22023';
  end if;
  if p_storage_path is null
    or p_storage_path not like v_cert.profile_id::text || '/certifications/%'
    or position('..' in p_storage_path) > 0 then
    raise exception 'The proof file must be stored in the worker''s certification folder' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = p_storage_path) then
    raise exception 'Upload the proof file first' using errcode = '22023';
  end if;

  v_old := v_cert.document_url;
  select * into v_actor from public.profiles where id = v_uid;

  insert into public.documents (organization_id, owner_id, uploaded_by, name, category, storage_path, mime_type, file_size)
  values (
    v_cert.organization_id,
    v_cert.profile_id,
    v_uid,
    left(v_cert.name || ' proof - ' || coalesce(nullif(btrim(p_file_name), ''), 'file'), 250),
    'certification',
    p_storage_path,
    p_mime_type,
    p_file_size
  );

  update public.certifications set document_url = p_storage_path where id = v_cert.id;

  if v_old is not null and v_old <> p_storage_path then
    select * into v_old_doc
    from public.documents
    where storage_path = v_old
      and category = 'certification'
      and organization_id = v_cert.organization_id
    order by created_at desc
    limit 1
    for update;

    if not found then
      insert into public.documents (
        organization_id, owner_id, uploaded_by, name, category, storage_path, recovered_at, recovered_by, recovery_reason
      ) values (
        v_cert.organization_id,
        v_cert.profile_id,
        v_uid,
        left(v_cert.name || ' previous proof', 250),
        'certification',
        v_old,
        now(),
        v_uid,
        'Previous certification proof preserved after replacement'
      )
      returning * into v_old_doc;
    elsif v_old_doc.recovered_at is null then
      update public.documents
      set recovered_at = now(),
          recovered_by = v_uid,
          recovery_reason = 'Previous certification proof preserved after replacement',
          updated_at = now()
      where id = v_old_doc.id
      returning * into v_old_doc;
    end if;

    perform public.recovery_upsert_entry(
      v_cert.organization_id,
      null,
      v_old_doc.id,
      'document',
      'workforce',
      'remove',
      v_uid,
      coalesce(v_old_doc.recovered_at, now()),
      'Previous certification proof preserved after replacement',
      'recoverable',
      'protected_historical',
      'workforce',
      v_old_doc.name,
      'Certification evidence history',
      null,
      jsonb_build_object(
        'category', 'certification',
        'storage_path', v_old,
        'owner_id', v_cert.profile_id,
        'certification_id', v_cert.id,
        'superseded_proof', true,
        'active_proof_path', p_storage_path
      )
    );

    perform public.recovery_log_event(
      v_cert.organization_id,
      v_uid,
      'document',
      v_old_doc.id,
      'certification_proof_superseded',
      jsonb_build_object(
        'certification_id', v_cert.id,
        'previous_path', v_old,
        'active_path', p_storage_path,
        'actor_role', v_actor.role
      )
    );
  end if;

  -- Returned path is informational. Saved previous proofs must not be physically deleted.
  return case when v_old is distinct from p_storage_path then v_old end;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Profile restore unarchives only; login activation stays separate
-- ---------------------------------------------------------------------------
create or replace function public.profiles_restore_does_not_reactivate()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.archived_at is not null then
    new.is_active := false;
  elsif old.archived_at is not null and new.archived_at is null then
    new.is_active := false;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_restore_does_not_reactivate on public.profiles;
create trigger profiles_restore_does_not_reactivate
  before update on public.profiles
  for each row execute function public.profiles_restore_does_not_reactivate();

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
  v_cert public.certifications%rowtype;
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
    -- Restoring a superseded certification proof does not change the active certification file.
  elsif v_row.record_type = 'certification' then
    select * into v_cert from public.certifications where id = v_row.original_record_id for update;
    if not found then
      raise exception 'Original certification is no longer available' using errcode = 'P0002';
    end if;
    if exists (
      select 1 from public.certifications c
      where c.id is distinct from v_cert.id
        and c.organization_id = v_cert.organization_id
        and c.profile_id = v_cert.profile_id
        and c.name = v_cert.name
        and c.certification_type is not distinct from v_cert.certification_type
        and c.recovered_at is null
    ) then
      update public.recovery_registry set recovery_status = 'blocked_review', updated_at = now() where id = v_row.id;
      raise exception 'An active certification with the same name already exists. Review before restoring.' using errcode = 'P0001';
    end if;
    select * into v_owner from public.profiles where id = (v_row.metadata->>'profile_id')::uuid;
    update public.certifications
    set recovered_at = null, recovered_by = null, recovery_reason = null, updated_at = now()
    where id = v_row.original_record_id;
    update public.documents
    set recovered_at = null, recovered_by = null, recovery_reason = null
    where storage_path = coalesce(v_cert.document_url, v_row.metadata->>'document_url')
      and organization_id = v_actor.organization_id;
  elsif v_row.record_type = 'project' then
    update public.projects set archived_at = null where id = v_row.original_record_id and organization_id = v_actor.organization_id;
  elsif v_row.record_type = 'profile' then
    -- Restore recovers the archived profile. It does not grant login or reactivate the account.
    update public.profiles
    set archived_at = null,
        is_active = false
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

-- ---------------------------------------------------------------------------
-- 3. Saved business records cannot bypass Recovery Center
-- ---------------------------------------------------------------------------
create or replace function public.prevent_direct_recoverable_delete()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_created timestamptz;
  v_owner uuid;
  v_profile uuid;
  v_document_url text;
  v_recovered text;
begin
  if current_setting('app.allow_recovery_permanent_delete', true) = 'on' then
    return old;
  end if;
  if current_setting('app.allow_project_hard_delete', true) = 'on' then
    return old;
  end if;

  v_recovered := to_jsonb(old)->>'recovered_at';
  if tg_table_name in ('documents', 'certifications', 'work_order_files', 'project_material_finish_photos', 'work_schedule_entries', 'subcontractor_requirements')
     and v_recovered is not null then
    raise exception 'This record must be moved to Recovery Center instead of deleted'
      using errcode = '42501';
  end if;

  -- Incomplete certification create rollback only: no proof was saved as a business record.
  if tg_table_name = 'certifications' then
    v_created := nullif(to_jsonb(old)->>'created_at', '')::timestamptz;
    v_owner := nullif(to_jsonb(old)->>'created_by', '')::uuid;
    v_profile := nullif(to_jsonb(old)->>'profile_id', '')::uuid;
    v_document_url := nullif(to_jsonb(old)->>'document_url', '');
    if v_document_url is null
       and v_recovered is null
       and v_created is not null
       and v_created > now() - interval '15 minutes'
       and (
         v_owner is not distinct from auth.uid()
         or v_owner is null
         or v_profile is not distinct from auth.uid()
       ) then
      return old;
    end if;
  end if;

  raise exception 'This record must be moved to Recovery Center instead of deleted'
    using errcode = '42501';
end;
$$;

create or replace function public.storage_path_is_saved_business_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (select 1 from public.documents d where d.storage_path = p_name)
    or exists (select 1 from public.project_material_finish_photos p where p.storage_path = p_name)
    or exists (select 1 from public.work_order_files f where f.storage_path = p_name)
    or exists (select 1 from public.certifications c where c.document_url = p_name)
    or exists (select 1 from public.project_payments p where p.proof_storage_path = p_name)
    or exists (select 1 from public.project_receipts r where r.proof_storage_path = p_name)
    or exists (select 1 from public.project_notes n where n.photo_path = p_name)
    or exists (select 1 from public.company_updates u where u.photo_path = p_name)
    or exists (select 1 from public.project_request_files f where f.storage_path = p_name);
$$;

drop policy if exists "Users delete own storage objects" on storage.objects;
drop policy if exists "Users delete own or managed storage objects" on storage.objects;
create policy "Users delete own or managed storage objects"
  on storage.objects for delete
  using (
    bucket_id in ('documents', 'project-files', 'avatars')
    and public.is_approved_user()
    and not public.storage_path_is_saved_business_file(name)
    and (
      public.has_management_role()
      or (
        (storage.foldername(name))[1] = auth.uid()::text
        and not public.storage_path_locked_for_current_user(name)
      )
    )
  );

drop policy if exists "Managers delete project finance storage" on storage.objects;
create policy "Managers delete project finance storage"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'project-finance'
    and public.has_management_role()
    and not public.storage_path_is_saved_business_file(name)
  );

drop policy if exists "Work order files removed by management" on storage.objects;
create policy "Work order files removed by management"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'work-order-files'
    and public.can_manage_work_order(public.work_order_folder_id(name))
    and not public.storage_path_is_saved_business_file(name)
  );

drop policy if exists "Admin or owner (unsubmitted) delete payment documents" on storage.objects;
create policy "Admin or owner (unsubmitted) delete payment documents"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'restricted-documents'
    and public.is_approved_user()
    and not public.storage_path_is_saved_business_file(name)
    and (
      public.is_admin()
      or ((storage.foldername(name))[1] = auth.uid()::text and not public.storage_path_referenced(name))
    )
  );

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
  ) or exists (
    select 1 from public.payments p where p.project_id = p_project_id
  ) then
    raise exception 'This project has protected financial history. Archive it instead of permanently deleting it.'
      using errcode = '42501';
  end if;

  if exists (select 1 from public.documents d where d.project_id = p_project_id)
     or exists (select 1 from public.project_notes n where n.project_id = p_project_id)
     or (to_regclass('public.project_material_finishes') is not null
         and exists (select 1 from public.project_material_finishes m where m.project_id = p_project_id))
     or (to_regclass('public.work_orders') is not null
         and exists (select 1 from public.work_orders w where w.project_id = p_project_id))
     or (to_regclass('public.work_schedule_entries') is not null
         and exists (select 1 from public.work_schedule_entries e where e.project_id = p_project_id))
     or (to_regclass('public.daily_project_closeouts') is not null
         and exists (select 1 from public.daily_project_closeouts c where c.project_id = p_project_id))
     or (to_regclass('public.attendance_records') is not null
         and exists (select 1 from public.attendance_records a where a.project_id = p_project_id))
  then
    raise exception 'This project has saved records that must go through Recovery Center. Archive it instead of permanently deleting it.'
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

revoke all on function public.document_protection(public.documents) from public, anon, authenticated;
revoke all on function public.profiles_restore_does_not_reactivate() from public, anon, authenticated;
revoke all on function public.prevent_direct_recoverable_delete() from public, anon, authenticated;
revoke all on function public.storage_path_is_saved_business_file(text) from public, anon;
grant execute on function public.storage_path_is_saved_business_file(text) to authenticated;
grant execute on function public.set_certification_proof(uuid, text, text, text, bigint) to authenticated;
grant execute on function public.restore_recovery_record(uuid, text) to authenticated;
grant execute on function public.admin_hard_delete_project(uuid) to authenticated;
