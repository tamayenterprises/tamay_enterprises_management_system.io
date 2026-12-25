-- TAMAY MANAGEMENT — Universal Recovery Center Development rollback tests.
-- DEVELOPMENT ONLY (project ref vxqthqcfdrlzocslgaha). Run AFTER:
--   1. 20261224010000_recovery_center_phase1.sql
--   2. 20261224020000_universal_recovery_center.sql
--   3. 20261224030000_universal_recovery_center_validation.sql
-- Run the WHOLE file at once. NOTHING IS SAVED. Temporary users, rows and storage
-- metadata created here are rolled back. This does not prove physical Storage deletes.
-- Do not run on Production. Do not void or restore live payments with this script.

create temp table urc_results (
  n serial primary key,
  section text,
  check_name text,
  result text,
  detail text
) on commit drop;

do $outer$
declare
  out jsonb := '[]'::jsonb;
  v_org uuid;
  v_admin uuid;
  v_pm uuid;
  v_emp uuid;
  v_sub uuid;
  v_client uuid;
  v_project uuid;
  v_doc uuid;
  v_photo uuid;
  v_cert uuid;
  v_finish uuid;
  v_mphoto uuid;
  v_place uuid;
  v_sched uuid;
  v_wo uuid;
  v_wofile uuid;
  v_req uuid;
  v_reg uuid;
  v_path text;
  v_path2 text;
  v_txt text;
  v_n integer;
  v_id uuid;
begin
  if to_regprocedure('public.storage_path_is_saved_business_file(text)') is null then
    out := out || jsonb_build_object('s', '0 INSTALL', 'c', 'validation follow-up installed', 'r', 'FAIL',
      'd', 'Install 20261224030000 after Phase 1 and Universal.');
  else
  begin
    execute $f$
      create function pg_temp.urc_as(p_user uuid) returns void language plpgsql as $b$
      begin
        perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
      end $b$
    $f$;
    execute $f$
      create function pg_temp.urc_root() returns void language plpgsql as $b$
      begin
        perform set_config('role', 'none', true);
        perform set_config('request.jwt.claims', '', true);
      end $b$
    $f$;
    execute $f$
      create function pg_temp.urc_val(p_user uuid, p_sql text) returns text language plpgsql as $b$
      declare v text;
      begin
        perform pg_temp.urc_as(p_user);
        begin
          execute p_sql into v;
          perform pg_temp.urc_root();
          return 'ok:' || coalesce(v, '');
        exception when others then
          perform pg_temp.urc_root();
          return 'error:' || sqlstate || ' ' || sqlerrm;
        end;
      end $b$
    $f$;
    execute $f$
      create function pg_temp.urc_exec(p_user uuid, p_sql text) returns text language plpgsql as $b$
      declare v_n integer;
      begin
        perform pg_temp.urc_as(p_user);
        begin
          execute p_sql;
          get diagnostics v_n = row_count;
          perform pg_temp.urc_root();
          return 'rows:' || v_n;
        exception when others then
          perform pg_temp.urc_root();
          return 'error:' || sqlstate || ' ' || sqlerrm;
        end;
      end $b$
    $f$;
    execute $f$
      create function pg_temp.urc_make_user(p_role text, p_org uuid, p_admin uuid) returns uuid language plpgsql as $b$
      declare v uuid := gen_random_uuid();
      begin
        insert into auth.users (id, email, raw_user_meta_data)
        values (v, 'urc-check-' || v || '@example.invalid', jsonb_build_object('first_name', 'URC', 'last_name', p_role));
        perform set_config('request.jwt.claims', json_build_object('sub', p_admin)::text, true);
        update public.profiles
        set role = p_role, approval_status = 'approved', is_active = true, archived_at = null, organization_id = p_org
        where id = v;
        perform set_config('request.jwt.claims', '', true);
        return v;
      end $b$
    $f$;

    select organization_id, id into v_org, v_admin
    from public.profiles
    where role = 'admin' and approval_status = 'approved' and is_active and archived_at is null
    order by created_at
    limit 1;
    if v_org is null then
      raise exception 'No approved admin profile is available for Development validation';
    end if;

    v_pm := pg_temp.urc_make_user('project_manager', v_org, v_admin);
    v_emp := pg_temp.urc_make_user('employee', v_org, v_admin);
    v_sub := pg_temp.urc_make_user('subcontractor', v_org, v_admin);
    v_client := pg_temp.urc_make_user('client', v_org, v_admin);

    insert into public.projects (organization_id, name, created_by)
    values (v_org, 'URC validation project', v_admin)
    returning id into v_project;

    -- Documents
    v_path := 'recovery-center-validation/' || v_admin || '/doc.pdf';
    insert into storage.objects (bucket_id, name) values ('documents', v_path);
    insert into public.documents (organization_id, owner_id, uploaded_by, project_id, name, category, storage_path, mime_type)
    values (v_org, v_admin, v_admin, v_project, 'URC validation document', 'miscellaneous', v_path, 'application/pdf')
    returning id into v_doc;
    v_txt := pg_temp.urc_val(v_admin, format('select (public.recover_record(%L, %L, %L)->>%L)', 'document', v_doc, 'URC document remove', 'id'));
    out := out || jsonb_build_object('s', 'DOCUMENT', 'c', 'authorized removal succeeds', 'r', case when v_txt like 'ok:%' then 'PASS' else 'FAIL' end, 'd', left(v_txt, 80));
    select id into v_reg from public.recovery_registry where record_type = 'document' and original_record_id = v_doc;
    out := out || jsonb_build_object('s', 'DOCUMENT', 'c', 'recovery entry registered', 'r', case when v_reg is not null then 'PASS' else 'FAIL' end);
    v_txt := pg_temp.urc_val(v_admin, format('select count(*)::text from public.documents where id = %L and recovered_at is null', v_doc));
    out := out || jsonb_build_object('s', 'DOCUMENT', 'c', 'active view excludes removed record', 'r', case when v_txt = 'ok:0' then 'PASS' else 'FAIL' end, 'd', v_txt);
    select count(*) into v_n from public.documents where id = v_doc and name = 'URC validation document';
    out := out || jsonb_build_object('s', 'DOCUMENT', 'c', 'original data remains preserved', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);
    v_txt := pg_temp.urc_val(v_emp, format('select count(*)::text from public.recovery_registry where id = %L', v_reg));
    out := out || jsonb_build_object('s', 'DOCUMENT', 'c', 'unauthorized users cannot inspect registry', 'r', case when v_txt = 'ok:0' then 'PASS' else 'FAIL' end, 'd', v_txt);
    v_txt := pg_temp.urc_val(v_admin, format('select (public.inspect_recovery_record(%L)->%L->>%L)', v_reg, 'original', 'name'));
    out := out || jsonb_build_object('s', 'DOCUMENT', 'c', 'authorized management can inspect', 'r', case when v_txt = 'ok:URC validation document' then 'PASS' else 'FAIL' end, 'd', left(v_txt, 80));
    v_txt := pg_temp.urc_val(v_admin, format('select (public.restore_recovery_record(%L, %L)->>%L)', v_reg, 'restore document', 'id'));
    out := out || jsonb_build_object('s', 'DOCUMENT', 'c', 'restoration preserves original id', 'r', case when v_txt = 'ok:' || v_doc then 'PASS' else 'FAIL' end, 'd', left(v_txt, 80));
    v_txt := pg_temp.urc_val(v_admin, format('select (public.restore_recovery_record(%L, %L)->>%L)', v_reg, 'restore again', 'already_restored'));
    out := out || jsonb_build_object('s', 'DOCUMENT', 'c', 'repeated restore does not duplicate', 'r', case when v_txt = 'ok:true' then 'PASS' else 'FAIL' end, 'd', v_txt);
    v_txt := pg_temp.urc_exec(v_admin, format('delete from public.documents where id = %L', v_doc));
    out := out || jsonb_build_object('s', 'DOCUMENT', 'c', 'direct delete of saved document fails', 'r', case when v_txt like 'error:%' then 'PASS' else 'FAIL' end, 'd', left(v_txt, 80));
    perform pg_temp.urc_as(v_admin);
    perform public.recover_record('document', v_doc, 'URC document remove again');
    perform pg_temp.urc_root();
    select id into v_reg from public.recovery_registry where record_type = 'document' and original_record_id = v_doc;
    v_txt := pg_temp.urc_val(v_emp, format('select public.permanently_delete_recovery_record(%L, %L)', v_reg, 'no'));
    out := out || jsonb_build_object('s', 'DOCUMENT', 'c', 'unauthorized permanent deletion fails', 'r', case when v_txt like 'error:%' then 'PASS' else 'FAIL' end, 'd', left(v_txt, 80));
    v_txt := pg_temp.urc_val(v_admin, format('select (public.permanently_delete_recovery_record(%L, %L)->>%L)', v_reg, 'eligible test delete', 'ok'));
    out := out || jsonb_build_object('s', 'DOCUMENT', 'c', 'eligible permanent deletion succeeds', 'r', case when v_txt = 'ok:true' then 'PASS' else 'FAIL' end, 'd', left(v_txt, 80));
    select count(*) into v_n from public.recovery_registry where id = v_reg and recovery_status = 'permanently_deleted';
    out := out || jsonb_build_object('s', 'DOCUMENT', 'c', 'minimal audit history remains', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);

    -- Project photo
    v_path := v_admin || '/' || v_project || '/urc-photo.jpg';
    insert into storage.objects (bucket_id, name) values ('project-files', v_path);
    insert into public.documents (organization_id, owner_id, uploaded_by, project_id, name, category, storage_path, mime_type)
    values (v_org, v_admin, v_admin, v_project, 'URC validation photo', 'work_photo', v_path, 'image/jpeg')
    returning id into v_photo;
    perform pg_temp.urc_as(v_admin);
    perform public.recover_record('project_photo', v_photo, 'URC photo remove');
    perform pg_temp.urc_root();
    select id into v_reg from public.recovery_registry where original_record_id = v_photo;
    out := out || jsonb_build_object('s', 'PHOTO', 'c', 'photo registered', 'r', case when v_reg is not null then 'PASS' else 'FAIL' end);
    perform pg_temp.urc_as(v_admin);
    perform public.restore_recovery_record(v_reg, 'restore photo');
    perform pg_temp.urc_root();
    select count(*) into v_n from public.documents where id = v_photo and recovered_at is null and project_id = v_project;
    out := out || jsonb_build_object('s', 'PHOTO', 'c', 'photo restored with original project', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);

    -- Client document
    v_path := v_client || '/' || v_project || '/urc-client.pdf';
    insert into storage.objects (bucket_id, name) values ('project-files', v_path);
    insert into public.documents (organization_id, owner_id, uploaded_by, project_id, name, category, storage_path)
    values (v_org, v_client, v_client, v_project, 'URC client upload', 'miscellaneous', v_path)
    returning id into v_id;
    perform pg_temp.urc_as(v_admin);
    perform public.recover_record('client_document', v_id, 'URC client document');
    perform pg_temp.urc_root();
    select count(*) into v_n from public.recovery_registry where original_record_id = v_id and record_type in ('client_document', 'document');
    out := out || jsonb_build_object('s', 'CLIENT FILE', 'c', 'client document registered', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);

    -- Certification + previous proof preservation
    insert into public.certifications (organization_id, profile_id, name, certification_type, created_by)
    values (v_org, v_emp, 'URC OSHA', 'OSHA', v_admin)
    returning id into v_cert;
    v_path := v_emp || '/certifications/urc-old.pdf';
    v_path2 := v_emp || '/certifications/urc-new.pdf';
    insert into storage.objects (bucket_id, name) values ('documents', v_path), ('documents', v_path2);
    perform pg_temp.urc_as(v_admin);
    perform public.set_certification_proof(v_cert, v_path, 'old.pdf', 'application/pdf', 12);
    perform public.set_certification_proof(v_cert, v_path2, 'new.pdf', 'application/pdf', 12);
    perform pg_temp.urc_root();
    select document_url into v_txt from public.certifications where id = v_cert;
    out := out || jsonb_build_object('s', 'CERT', 'c', 'replacement makes the new proof active', 'r', case when v_txt = v_path2 then 'PASS' else 'FAIL' end, 'd', v_txt);
    select count(*) into v_n from public.documents where storage_path = v_path and recovered_at is not null;
    out := out || jsonb_build_object('s', 'CERT', 'c', 'previous proof remains preserved and inactive', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);
    select count(*) into v_n from storage.objects where name = v_path;
    out := out || jsonb_build_object('s', 'CERT', 'c', 'previous proof storage metadata still exists', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);
    select count(*) into v_n from public.recovery_registry where metadata->>'storage_path' = v_path and metadata->>'superseded_proof' = 'true';
    out := out || jsonb_build_object('s', 'CERT', 'c', 'previous proof is registered for review', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);
    perform pg_temp.urc_as(v_admin);
    perform public.remove_certification(v_cert);
    perform pg_temp.urc_root();
    select id into v_reg from public.recovery_registry where record_type = 'certification' and original_record_id = v_cert;
    v_txt := pg_temp.urc_val(v_admin, format('select public.permanently_delete_recovery_record(%L, %L)', v_reg, 'cannot delete cert'));
    out := out || jsonb_build_object('s', 'CERT', 'c', 'protected permanent deletion fails', 'r', case when v_txt like 'error:%' then 'PASS' else 'FAIL' end, 'd', left(v_txt, 80));
    perform pg_temp.urc_as(v_admin);
    perform public.restore_recovery_record(v_reg, 'restore cert');
    perform pg_temp.urc_root();
    select count(*) into v_n from public.certifications where id = v_cert and recovered_at is null and document_url = v_path2;
    out := out || jsonb_build_object('s', 'CERT', 'c', 'certification restore keeps original id and active proof', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);

    -- Profiles
    perform pg_temp.urc_as(v_admin);
    update public.profiles set archived_at = now(), is_active = false where id = v_emp;
    perform pg_temp.urc_root();
    select id into v_reg from public.recovery_registry where record_type = 'profile' and original_record_id = v_emp;
    out := out || jsonb_build_object('s', 'PROFILE', 'c', 'archived employee registered', 'r', case when v_reg is not null then 'PASS' else 'FAIL' end);
    perform pg_temp.urc_as(v_admin);
    perform public.restore_recovery_record(v_reg, 'restore employee');
    perform pg_temp.urc_root();
    select count(*) into v_n from public.profiles where id = v_emp and archived_at is null and is_active is false;
    out := out || jsonb_build_object('s', 'PROFILE', 'c', 'restore does not reactivate login', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);
    perform pg_temp.urc_as(v_admin);
    update public.profiles set archived_at = now(), is_active = false, approval_status = 'pending' where id = v_client;
    perform pg_temp.urc_root();
    select id into v_reg from public.recovery_registry where record_type = 'profile' and original_record_id = v_client;
    perform pg_temp.urc_as(v_admin);
    perform public.restore_recovery_record(v_reg, 'restore pending client');
    perform pg_temp.urc_root();
    select count(*) into v_n from public.profiles where id = v_client and archived_at is null and is_active is false and approval_status = 'pending';
    out := out || jsonb_build_object('s', 'PROFILE', 'c', 'pending account stays pending and inactive', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);
    perform pg_temp.urc_as(v_admin);
    update public.profiles set archived_at = now(), is_active = false, approval_status = 'rejected' where id = v_sub;
    perform pg_temp.urc_root();
    select id into v_reg from public.recovery_registry where record_type = 'profile' and original_record_id = v_sub;
    perform pg_temp.urc_as(v_admin);
    perform public.restore_recovery_record(v_reg, 'restore revoked sub');
    perform pg_temp.urc_root();
    select count(*) into v_n from public.profiles where id = v_sub and archived_at is null and is_active is false and approval_status = 'rejected';
    out := out || jsonb_build_object('s', 'PROFILE', 'c', 'revoked account stays revoked and inactive', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);
    perform pg_temp.urc_as(v_admin);
    update public.profiles set is_active = false where id = v_emp;
    perform pg_temp.urc_root();
    select count(*) into v_n from public.profiles where id = v_emp and archived_at is null and is_active is false and approval_status = 'approved';
    out := out || jsonb_build_object('s', 'PROFILE', 'c', 'approved inactive profile remains inactive until activation', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);
    v_txt := pg_temp.urc_val(v_admin, format('select public.set_worker_status(%L, %L, %L)->>%L', v_emp, 'activate', 'URC activate', 'ok'));
    out := out || jsonb_build_object('s', 'PROFILE', 'c', 'explicit activation succeeds for approved restored worker', 'r', case when v_txt = 'ok:true' then 'PASS' else 'FAIL' end, 'd', left(v_txt, 80));

    -- Project archive
    perform pg_temp.urc_as(v_admin);
    update public.projects set archived_at = now() where id = v_project;
    perform pg_temp.urc_root();
    select id into v_reg from public.recovery_registry where record_type = 'project' and original_record_id = v_project;
    out := out || jsonb_build_object('s', 'PROJECT', 'c', 'archived project registered', 'r', case when v_reg is not null then 'PASS' else 'FAIL' end);
    perform pg_temp.urc_as(v_admin);
    perform public.restore_recovery_record(v_reg, 'restore project');
    perform pg_temp.urc_root();
    select count(*) into v_n from public.projects where id = v_project and archived_at is null;
    out := out || jsonb_build_object('s', 'PROJECT', 'c', 'project restore preserves original id', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);
    v_txt := pg_temp.urc_val(v_admin, format('select public.admin_hard_delete_project(%L)', v_project));
    out := out || jsonb_build_object('s', 'PROJECT', 'c', 'hard-delete cannot cascade saved project records',
      'r', case when v_txt like 'error:%' then 'PASS' else 'FAIL' end, 'd', left(v_txt, 90));
    select count(*) into v_n from public.projects where id = v_project;
    out := out || jsonb_build_object('s', 'PROJECT', 'c', 'blocked hard-delete leaves the original project',
      'r', case when v_n = 1 then 'PASS' else 'FAIL' end);

    -- Materials
    insert into public.project_material_finishes (organization_id, project_id, category, room_location, product_name, added_by)
    values (v_org, v_project, 'other', 'Kitchen', 'URC tile', v_admin)
    returning id into v_finish;
    insert into public.project_material_finish_photos (organization_id, material_finish_id, storage_path, uploaded_by)
    values (v_org, v_finish, v_admin || '/' || v_project || '/urc-material.jpg', v_admin)
    returning id into v_mphoto;
    update public.project_material_finishes set archived_at = now() where id = v_finish;
    select id into v_reg from public.recovery_registry where record_type = 'material_finish' and original_record_id = v_finish;
    out := out || jsonb_build_object('s', 'MATERIALS', 'c', 'archived finish registered', 'r', case when v_reg is not null then 'PASS' else 'FAIL' end);
    perform pg_temp.urc_as(v_admin);
    perform public.recover_record('material_finish_photo', v_mphoto, 'URC photo');
    perform public.restore_recovery_record(v_reg, 'restore finish');
    perform pg_temp.urc_root();
    select count(*) into v_n from public.project_material_finishes where id = v_finish and archived_at is null;
    out := out || jsonb_build_object('s', 'MATERIALS', 'c', 'finish restored', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);

    -- Nearby
    insert into public.nearby_saved_places (organization_id, place_type, category, business_name, address, created_by)
    values (v_org, 'supplier', 'hardware', 'URC Supply', '100 Test Ave', v_admin)
    returning id into v_place;
    update public.nearby_saved_places set archived_at = now() where id = v_place;
    select id into v_reg from public.recovery_registry where record_type = 'nearby_saved_place' and original_record_id = v_place;
    out := out || jsonb_build_object('s', 'NEARBY', 'c', 'archived place registered', 'r', case when v_reg is not null then 'PASS' else 'FAIL' end);
    perform pg_temp.urc_as(v_admin);
    perform public.restore_recovery_record(v_reg, 'restore place');
    perform pg_temp.urc_root();
    select count(*) into v_n from public.nearby_saved_places where id = v_place and archived_at is null;
    out := out || jsonb_build_object('s', 'NEARBY', 'c', 'place restored with original id', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);

    -- Schedule
    insert into public.work_schedule_entries (organization_id, project_id, work_date, start_time, task, created_by)
    values (v_org, v_project, current_date, '08:00', 'URC task', v_admin)
    returning id into v_sched;
    perform pg_temp.urc_as(v_admin);
    perform public.delete_work_schedule_entry(v_sched);
    perform pg_temp.urc_root();
    select id into v_reg from public.recovery_registry where record_type = 'work_schedule_entry' and original_record_id = v_sched;
    out := out || jsonb_build_object('s', 'SCHEDULE', 'c', 'cancelled entry registered', 'r', case when v_reg is not null then 'PASS' else 'FAIL' end);
    perform pg_temp.urc_as(v_admin);
    perform public.restore_recovery_record(v_reg, 'restore schedule');
    perform pg_temp.urc_root();
    select count(*) into v_n from public.work_schedule_entries where id = v_sched and recovered_at is null;
    out := out || jsonb_build_object('s', 'SCHEDULE', 'c', 'schedule restored', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);

    -- Work order file
    insert into public.work_orders (organization_id, project_id, subcontractor_id, title, created_by)
    values (v_org, v_project, v_sub, 'URC work order', v_admin)
    returning id into v_wo;
    insert into public.work_order_files (work_order_id, organization_id, uploaded_by, kind, category, name, storage_path)
    values (v_wo, v_org, v_admin, 'reference', 'other', 'URC WO file', v_wo || '/reference/urc.pdf')
    returning id into v_wofile;
    perform pg_temp.urc_as(v_admin);
    perform public.recover_record('work_order_file', v_wofile, 'URC WO file');
    perform pg_temp.urc_root();
    select id into v_reg from public.recovery_registry where record_type = 'work_order_file' and original_record_id = v_wofile;
    out := out || jsonb_build_object('s', 'WORK ORDER FILE', 'c', 'file registered', 'r', case when v_reg is not null then 'PASS' else 'FAIL' end);
    perform pg_temp.urc_as(v_admin);
    perform public.restore_recovery_record(v_reg, 'restore WO file');
    perform pg_temp.urc_root();
    select count(*) into v_n from public.work_order_files where id = v_wofile and recovered_at is null and work_order_id = v_wo;
    out := out || jsonb_build_object('s', 'WORK ORDER FILE', 'c', 'file restored with original work order', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);

    -- Custom requirement
    insert into public.subcontractor_requirements (organization_id, profile_id, requirement_key, custom_label, created_by)
    values (v_org, v_sub, 'other', 'URC custom', v_admin)
    returning id into v_req;
    perform pg_temp.urc_as(v_admin);
    perform public.recover_record('subcontractor_requirement', v_req, 'URC requirement');
    perform pg_temp.urc_root();
    select id into v_reg from public.recovery_registry where record_type = 'subcontractor_requirement' and original_record_id = v_req;
    out := out || jsonb_build_object('s', 'REQUIREMENT', 'c', 'custom requirement registered', 'r', case when v_reg is not null then 'PASS' else 'FAIL' end);
    perform pg_temp.urc_as(v_admin);
    perform public.restore_recovery_record(v_reg, 'restore requirement');
    perform pg_temp.urc_root();
    select count(*) into v_n from public.subcontractor_requirements where id = v_req and recovered_at is null;
    out := out || jsonb_build_object('s', 'REQUIREMENT', 'c', 'requirement restored', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);

    -- PM without flags
    v_txt := pg_temp.urc_val(v_pm, 'select public.can_view_recovery_center()::text');
    out := out || jsonb_build_object('s', 'ROLES', 'c', 'project manager can view Recovery Center when page access allows', 'r', case when v_txt in ('ok:true', 'ok:t') then 'PASS' else 'FAIL' end, 'd', v_txt);
    v_txt := pg_temp.urc_val(v_emp, 'select public.can_view_recovery_center()::text');
    out := out || jsonb_build_object('s', 'ROLES', 'c', 'employee cannot view Recovery Center', 'r', case when v_txt in ('ok:false', 'ok:f') then 'PASS' else 'FAIL' end, 'd', v_txt);
    v_txt := pg_temp.urc_val(v_client, 'select count(*)::text from public.recovery_registry');
    out := out || jsonb_build_object('s', 'ROLES', 'c', 'client cannot inspect registry', 'r', case when v_txt = 'ok:0' then 'PASS' else 'FAIL' end, 'd', v_txt);

    -- Saved storage path cannot be treated as unsaved
    out := out || jsonb_build_object('s', 'STORAGE GUARD', 'c', 'saved certification path is locked',
      'r', case when public.storage_path_is_saved_business_file(v_path2) then 'PASS' else 'FAIL' end);
    out := out || jsonb_build_object('s', 'STORAGE GUARD', 'c', 'unsaved temporary path is not locked',
      'r', case when not public.storage_path_is_saved_business_file('recovery-center-validation/never-saved.pdf') then 'PASS' else 'FAIL' end);

    -- Failed restore consistency: missing original
    insert into public.recovery_registry (
      organization_id, original_record_id, record_type, original_module, removal_action, recovery_status, protection_classification
    ) values (
      v_org, gen_random_uuid(), 'document', 'documents', 'remove', 'recoverable', 'standard'
    ) returning id into v_reg;
    v_txt := pg_temp.urc_val(v_admin, format('select public.restore_recovery_record(%L, %L)', v_reg, 'missing'));
    select recovery_status into v_txt from public.recovery_registry where id = v_reg;
    out := out || jsonb_build_object('s', 'CONSISTENCY', 'c', 'failed restore does not mark registry restored',
      'r', case when v_txt is distinct from 'restored' then 'PASS' else 'FAIL' end, 'd', v_txt);

    raise exception 'urc_check_rollback';
  exception when others then
    if sqlerrm <> 'urc_check_rollback' then
      out := out || jsonb_build_object('s', 'ERROR', 'c', sqlerrm, 'r', 'FAIL');
    end if;
  end;
  end if;

  insert into urc_results (section, check_name, result, detail)
  select e ->> 's', e ->> 'c', e ->> 'r', e ->> 'd'
  from jsonb_array_elements(out) with ordinality as t(e, ord)
  order by ord;
end
$outer$;

select 0 as n, 'SUMMARY' as section,
  format('%s passed, %s failed of %s checks — nothing was saved (all test data rolled back)',
    count(*) filter (where result = 'PASS'), count(*) filter (where result = 'FAIL'),
    count(*) filter (where result in ('PASS', 'FAIL'))) as check_name,
  case when count(*) filter (where result = 'FAIL') = 0 then 'PASS' else 'FAIL' end as result,
  null::text as detail
from urc_results
union all
select n, section, check_name, result, detail from urc_results
order by n;
