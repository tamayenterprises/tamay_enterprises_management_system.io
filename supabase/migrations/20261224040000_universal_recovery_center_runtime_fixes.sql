-- Universal Recovery Center runtime fixes.
-- ADDITIVE to 20261224010000, 20261224020000, and 20261224030000.
-- Casts certification/project enum status values to text for registry writes.
-- Stops SQL deletes against storage.objects; Storage API removes unshared files.
-- Does not rewrite payment amounts, restore live payments, or delete real records.
-- Does NOT apply to Production until Carlos reviews.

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

revoke all on function public.recover_record(text, uuid, text) from public, anon;
revoke all on function public.permanently_delete_recovery_record(uuid, text) from public, anon;
revoke all on function public.register_historical_recovery_records() from public, anon;
grant execute on function public.recover_record(text, uuid, text) to authenticated;
grant execute on function public.permanently_delete_recovery_record(uuid, text) to authenticated;
grant execute on function public.register_historical_recovery_records() to authenticated;

select 'Universal Recovery Center runtime fixes installed' as status;
