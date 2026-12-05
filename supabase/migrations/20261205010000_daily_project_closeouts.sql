-- Daily Project Closeout Responsibility — employee clock-out gate (MVP).
--
-- Management assigns one Daily Update Responsible per project + work date.
-- That employee must complete closeout fields (or receive a management override)
-- before WORK_ENDED is approved. Photos stay on existing project_notes.
--
-- ADDITIVE. Safe to re-run. Does not modify Production data rows.
-- Rollback notes at the end.

-- ---------------------------------------------------------------------------
-- 1. Validation result for the clock-out gate
-- ---------------------------------------------------------------------------
do $$ begin
  alter type public.attendance_validation_result add value if not exists 'rejected_project_closeout_required';
exception
  when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Table: one closeout per project + work date
-- ---------------------------------------------------------------------------
create table if not exists public.daily_project_closeouts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  work_date date not null,
  responsible_profile_id uuid references public.profiles (id) on delete set null,
  work_completed text,
  next_workday_plan text,
  materials_needed text,
  no_materials_needed boolean not null default false,
  tools_needed text,
  no_tools_needed boolean not null default false,
  issues_notes text,
  no_issues boolean not null default false,
  project_note_id uuid references public.project_notes (id) on delete set null,
  completed_at timestamptz,
  completed_by uuid references public.profiles (id) on delete set null,
  override_at timestamptz,
  override_by uuid references public.profiles (id) on delete set null,
  override_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint daily_project_closeouts_unique unique (project_id, work_date),
  constraint daily_project_closeouts_materials_check check (
    not (no_materials_needed and char_length(btrim(coalesce(materials_needed, ''))) > 0)
  ),
  constraint daily_project_closeouts_tools_check check (
    not (no_tools_needed and char_length(btrim(coalesce(tools_needed, ''))) > 0)
  ),
  constraint daily_project_closeouts_override_reason_check check (
    override_at is null
    or (
      char_length(btrim(coalesce(override_reason, ''))) >= 3
      and char_length(coalesce(override_reason, '')) <= 500
    )
  ),
  constraint daily_project_closeouts_text_length_check check (
    char_length(coalesce(work_completed, '')) <= 4000
    and char_length(coalesce(next_workday_plan, '')) <= 4000
    and char_length(coalesce(materials_needed, '')) <= 2000
    and char_length(coalesce(tools_needed, '')) <= 2000
    and char_length(coalesce(issues_notes, '')) <= 2000
  )
);

create index if not exists daily_project_closeouts_responsible_date_idx
  on public.daily_project_closeouts (responsible_profile_id, work_date);

create index if not exists daily_project_closeouts_org_date_idx
  on public.daily_project_closeouts (organization_id, work_date);

drop trigger if exists daily_project_closeouts_updated_at on public.daily_project_closeouts;
create trigger daily_project_closeouts_updated_at
  before update on public.daily_project_closeouts
  for each row execute function public.set_updated_at();

alter table public.daily_project_closeouts enable row level security;
revoke all on public.daily_project_closeouts from anon, authenticated;
grant select on public.daily_project_closeouts to authenticated;

drop policy if exists "View daily project closeouts" on public.daily_project_closeouts;
create policy "View daily project closeouts"
  on public.daily_project_closeouts for select
  to authenticated
  using (
    public.is_approved_user()
    and (
      public.has_management_role()
      or public.is_assigned_to_project(project_id)
      or responsible_profile_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------
create or replace function public.app_work_date(p_at timestamptz default now())
returns date
language sql
stable
set search_path = public
as $$
  select (timezone('America/New_York', coalesce(p_at, now())))::date;
$$;

create or replace function public.daily_closeout_is_satisfied(p_row public.daily_project_closeouts)
returns boolean
language sql
stable
set search_path = public
as $$
  select
    p_row.completed_at is not null
    or p_row.override_at is not null;
$$;

create or replace function public.closeout_blocks_work_ended(p_user_id uuid, p_project_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_work_date date := public.app_work_date();
  v_row public.daily_project_closeouts%rowtype;
begin
  if p_user_id is null or p_project_id is null then
    return false;
  end if;

  select * into v_row
  from public.daily_project_closeouts
  where project_id = p_project_id
    and work_date = v_work_date
    and responsible_profile_id = p_user_id
  limit 1;

  if not found then
    return false;
  end if;

  return not public.daily_closeout_is_satisfied(v_row);
end;
$$;

revoke all on function public.closeout_blocks_work_ended(uuid, uuid) from public, anon, authenticated;
grant execute on function public.closeout_blocks_work_ended(uuid, uuid) to authenticated;
grant execute on function public.app_work_date(timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Management: assign / clear Daily Update Responsible
-- ---------------------------------------------------------------------------
create or replace function public.set_daily_update_responsible(
  p_project_id uuid,
  p_profile_id uuid,
  p_work_date date default null
)
returns public.daily_project_closeouts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_project public.projects%rowtype;
  v_worker public.profiles%rowtype;
  v_work_date date := coalesce(p_work_date, public.app_work_date());
  v_row public.daily_project_closeouts%rowtype;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if not public.has_management_role() then
    raise exception 'Only management can assign Daily Update Responsible';
  end if;
  if p_project_id is null or p_profile_id is null then
    raise exception 'Project and worker are required';
  end if;

  select * into v_project
  from public.projects
  where id = p_project_id and archived_at is null;
  if not found then
    raise exception 'Project not found';
  end if;
  if not public.same_organization(v_project.organization_id) then
    raise exception 'Project organization mismatch';
  end if;

  select * into v_worker from public.profiles where id = p_profile_id;
  if not found
     or v_worker.organization_id is distinct from v_project.organization_id
     or v_worker.approval_status <> 'approved'
     or not v_worker.is_active
     or v_worker.archived_at is not null then
    raise exception 'Worker is not available for this project';
  end if;

  if not exists (
    select 1
    from public.project_assignments a
    where a.project_id = p_project_id
      and a.profile_id = p_profile_id
      and a.is_active
  ) then
    raise exception 'Worker must be assigned to the project first';
  end if;

  insert into public.daily_project_closeouts (
    organization_id, project_id, work_date, responsible_profile_id
  ) values (
    v_project.organization_id, p_project_id, v_work_date, p_profile_id
  )
  on conflict (project_id, work_date) do update
    set responsible_profile_id = excluded.responsible_profile_id,
        updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.clear_daily_update_responsible(
  p_project_id uuid,
  p_work_date date default null
)
returns public.daily_project_closeouts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_project public.projects%rowtype;
  v_work_date date := coalesce(p_work_date, public.app_work_date());
  v_row public.daily_project_closeouts%rowtype;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if not public.has_management_role() then
    raise exception 'Only management can clear Daily Update Responsible';
  end if;

  select * into v_project
  from public.projects
  where id = p_project_id and archived_at is null;
  if not found then
    raise exception 'Project not found';
  end if;
  if not public.same_organization(v_project.organization_id) then
    raise exception 'Project organization mismatch';
  end if;

  update public.daily_project_closeouts
  set responsible_profile_id = null,
      updated_at = now()
  where project_id = p_project_id
    and work_date = v_work_date
  returning * into v_row;

  if not found then
    insert into public.daily_project_closeouts (
      organization_id, project_id, work_date, responsible_profile_id
    ) values (
      v_project.organization_id, p_project_id, v_work_date, null
    )
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Responsible employee: complete closeout
-- ---------------------------------------------------------------------------
create or replace function public.complete_daily_project_closeout(
  p_project_id uuid,
  p_work_completed text,
  p_next_workday_plan text,
  p_materials_needed text default null,
  p_no_materials_needed boolean default false,
  p_tools_needed text default null,
  p_no_tools_needed boolean default false,
  p_issues_notes text default null,
  p_no_issues boolean default false,
  p_project_note_id uuid default null,
  p_work_date date default null
)
returns public.daily_project_closeouts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_project public.projects%rowtype;
  v_work_date date := coalesce(p_work_date, public.app_work_date());
  v_row public.daily_project_closeouts%rowtype;
  v_work text := nullif(btrim(coalesce(p_work_completed, '')), '');
  v_next text := nullif(btrim(coalesce(p_next_workday_plan, '')), '');
  v_materials text := nullif(btrim(coalesce(p_materials_needed, '')), '');
  v_tools text := nullif(btrim(coalesce(p_tools_needed, '')), '');
  v_issues text := nullif(btrim(coalesce(p_issues_notes, '')), '');
  v_no_materials boolean := coalesce(p_no_materials_needed, false);
  v_no_tools boolean := coalesce(p_no_tools_needed, false);
  v_no_issues boolean := coalesce(p_no_issues, false);
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.approval_status <> 'approved' or not v_profile.is_active then
    raise exception 'Approved active profile required';
  end if;

  select * into v_project
  from public.projects
  where id = p_project_id and archived_at is null;
  if not found then
    raise exception 'Project not found';
  end if;
  if v_project.organization_id is distinct from v_profile.organization_id
     and not public.has_management_role() then
    raise exception 'Project organization mismatch';
  end if;

  select * into v_row
  from public.daily_project_closeouts
  where project_id = p_project_id and work_date = v_work_date
  for update;

  if not found then
    raise exception 'No Daily Update Responsible is assigned for this project today';
  end if;

  if v_row.responsible_profile_id is distinct from v_uid
     and not public.has_management_role() then
    raise exception 'Only the Daily Update Responsible can complete this closeout';
  end if;

  if v_work is null then
    raise exception 'Work Completed Today is required';
  end if;
  if v_next is null then
    raise exception 'Next Workday Plan is required';
  end if;
  if not v_no_materials and v_materials is null then
    raise exception 'Enter materials needed, or check No materials needed';
  end if;
  if not v_no_tools and v_tools is null then
    raise exception 'Enter tools needed, or check No additional tools needed';
  end if;
  if v_no_materials then
    v_materials := null;
  end if;
  if v_no_tools then
    v_tools := null;
  end if;
  if v_no_issues then
    v_issues := null;
  end if;

  if p_project_note_id is not null then
    if not exists (
      select 1 from public.project_notes n
      where n.id = p_project_note_id and n.project_id = p_project_id
    ) then
      raise exception 'Project update photo note was not found for this project';
    end if;
  end if;

  update public.daily_project_closeouts
  set work_completed = v_work,
      next_workday_plan = v_next,
      materials_needed = v_materials,
      no_materials_needed = v_no_materials,
      tools_needed = v_tools,
      no_tools_needed = v_no_tools,
      issues_notes = v_issues,
      no_issues = v_no_issues,
      project_note_id = coalesce(p_project_note_id, project_note_id),
      completed_at = coalesce(completed_at, now()),
      completed_by = coalesce(completed_by, v_uid),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Management override (does not let the employee override themselves)
-- ---------------------------------------------------------------------------
create or replace function public.override_daily_project_closeout(
  p_project_id uuid,
  p_reason text,
  p_work_date date default null,
  p_profile_id uuid default null
)
returns public.daily_project_closeouts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_project public.projects%rowtype;
  v_work_date date := coalesce(p_work_date, public.app_work_date());
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_row public.daily_project_closeouts%rowtype;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if not public.has_management_role() then
    raise exception 'Only management can override project closeout';
  end if;
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'Override reason is required';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'Override reason is too long';
  end if;

  select * into v_project
  from public.projects
  where id = p_project_id and archived_at is null;
  if not found then
    raise exception 'Project not found';
  end if;
  if not public.same_organization(v_project.organization_id) then
    raise exception 'Project organization mismatch';
  end if;

  insert into public.daily_project_closeouts (
    organization_id, project_id, work_date, responsible_profile_id
  ) values (
    v_project.organization_id,
    p_project_id,
    v_work_date,
    p_profile_id
  )
  on conflict (project_id, work_date) do update
    set organization_id = excluded.organization_id,
        responsible_profile_id = coalesce(
          daily_project_closeouts.responsible_profile_id,
          excluded.responsible_profile_id
        ),
        updated_at = now()
  returning * into v_row;

  if v_row.responsible_profile_id is not null
     and v_row.responsible_profile_id = v_uid then
    raise exception 'You cannot override your own project closeout requirement';
  end if;

  update public.daily_project_closeouts
  set override_at = now(),
      override_by = v_uid,
      override_reason = v_reason,
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.set_daily_update_responsible(uuid, uuid, date) from public, anon;
revoke all on function public.clear_daily_update_responsible(uuid, date) from public, anon;
revoke all on function public.complete_daily_project_closeout(uuid, text, text, text, boolean, text, boolean, text, boolean, uuid, date) from public, anon;
revoke all on function public.override_daily_project_closeout(uuid, text, date, uuid) from public, anon;

grant execute on function public.set_daily_update_responsible(uuid, uuid, date) to authenticated;
grant execute on function public.clear_daily_update_responsible(uuid, date) to authenticated;
grant execute on function public.complete_daily_project_closeout(uuid, text, text, text, boolean, text, boolean, text, boolean, uuid, date) to authenticated;
grant execute on function public.override_daily_project_closeout(uuid, text, date, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Clock-out gate inside record_attendance_action
-- ---------------------------------------------------------------------------
create or replace function public.record_attendance_action(
  p_action public.attendance_action_type,
  p_project_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters double precision,
  p_device_info jsonb default null,
  p_idempotency_key text default null,
  p_session_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_project public.projects%rowtype;
  v_settings public.organization_attendance_settings%rowtype;
  v_open public.attendance_records%rowtype;
  v_distance double precision;
  v_max_accuracy double precision;
  v_radius double precision;
  v_result public.attendance_validation_result;
  v_reason text;
  v_attempt_id uuid;
  v_event_id uuid;
  v_record_id uuid;
  v_now timestamptz := now();
  v_break_seconds numeric;
  v_elapsed_seconds numeric;
  v_paid_hours numeric;
  v_existing_attempt uuid;
  v_is_management boolean := public.has_management_role();
  v_suspicious boolean := false;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.approval_status <> 'approved' or not v_profile.is_active then
    raise exception 'Approved active profile required';
  end if;

  if p_idempotency_key is not null then
    select id into v_existing_attempt
    from public.attendance_attempts
    where user_id = v_uid and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object(
        'ok', false,
        'validation_result', 'rejected_duplicate',
        'rejection_reason', 'Duplicate submission ignored',
        'attempt_id', v_existing_attempt
      );
    end if;
  end if;

  if p_project_id is null then
    raise exception 'Project is required for geofenced attendance';
  end if;

  select * into v_project from public.projects where id = p_project_id and archived_at is null;
  if not found then
    raise exception 'Project not found';
  end if;

  if v_project.organization_id is distinct from v_profile.organization_id
     and not v_is_management then
    raise exception 'Project organization mismatch';
  end if;

  select * into v_settings
  from public.organization_attendance_settings
  where organization_id = v_profile.organization_id;

  v_max_accuracy := coalesce(v_settings.max_gps_accuracy_meters, 45.72);
  v_radius := coalesce(v_project.geofence_radius_meters, coalesce(v_settings.default_geofence_radius_meters, 91.44));

  v_suspicious := public.looks_like_missing_ct_longitude_sign(
    v_project.latitude,
    v_project.longitude,
    coalesce(v_settings.region_min_latitude, 40.9),
    coalesce(v_settings.region_max_latitude, 42.1),
    coalesce(v_settings.region_min_longitude, -73.8),
    coalesce(v_settings.region_max_longitude, -71.7)
  );

  if not v_is_management and not public.is_assigned_to_project(p_project_id) then
    v_result := 'rejected_not_assigned';
    v_reason := 'You are not assigned to this project';
  elsif v_suspicious then
    v_result := 'rejected_project_unverified';
    if v_is_management then
      v_reason :=
        'The saved project coordinates appear inconsistent with the project address. Warning: the project longitude is positive, but Connecticut addresses require a western (negative) longitude. Phone Latitude: ' ||
        coalesce(round(p_latitude::numeric, 5)::text, 'n/a') ||
        ', Phone Longitude: ' || coalesce(round(p_longitude::numeric, 5)::text, 'n/a') ||
        '. Project Latitude: ' || coalesce(round(v_project.latitude::numeric, 5)::text, 'n/a') ||
        ', Project Longitude: ' || coalesce(round(v_project.longitude::numeric, 5)::text, 'n/a') ||
        '. Re-verify the job-site location before enabling attendance.';
    else
      v_reason := 'We could not verify the project location correctly. Please contact an administrator.';
    end if;
  elsif v_project.location_verification_status is distinct from 'verified'
        or v_project.latitude is null
        or v_project.longitude is null then
    v_result := 'rejected_project_unverified';
    v_reason := 'Project location is not verified. Ask an administrator to verify the job-site coordinates, or submit an exception request.';
  elsif p_latitude is null or p_longitude is null then
    v_result := 'rejected_location_unavailable';
    v_reason := 'Location was not available. Enable location services and try again.';
  elsif p_accuracy_meters is null or p_accuracy_meters > v_max_accuracy then
    v_result := 'rejected_poor_accuracy';
    v_reason :=
      'GPS accuracy is too low (' ||
      round(coalesce(p_accuracy_meters, -1))::text ||
      ' m). Enable precise location, move near a window or open area, wait briefly, then retry. If the problem continues, submit an exception request.';
  else
    v_distance := public.haversine_meters(
      p_latitude, p_longitude, v_project.latitude, v_project.longitude
    );

    if v_distance is not null
       and v_distance > coalesce(v_settings.suspicious_distance_meters, 160934.4)
       and public.address_looks_like_connecticut(coalesce(v_project.job_site_address, v_project.location)) then
      v_result := 'rejected_outside_geofence';
      if v_is_management then
        v_reason :=
          'The saved project coordinates appear inconsistent with the project address. Calculated distance is ' ||
          round(v_distance)::text || ' m (' || round((v_distance / 1609.344)::numeric, 2)::text ||
          ' mi). Phone Latitude: ' || round(p_latitude::numeric, 5)::text ||
          ', Phone Longitude: ' || round(p_longitude::numeric, 5)::text ||
          '. Project Latitude: ' || round(v_project.latitude::numeric, 5)::text ||
          ', Project Longitude: ' || round(v_project.longitude::numeric, 5)::text ||
          '. Please verify the job-site location.';
      else
        v_reason := 'We could not verify the project location correctly. Please contact an administrator.';
      end if;
    elsif v_distance is null or v_distance > v_radius then
      v_result := 'rejected_outside_geofence';
      if v_is_management then
        v_reason :=
          'You appear ' || round(coalesce(v_distance, -1))::text ||
          ' m from the saved job-site GPS (allowed ' || round(v_radius)::text ||
          ' m). Phone Latitude: ' || round(p_latitude::numeric, 5)::text ||
          ', Phone Longitude: ' || round(p_longitude::numeric, 5)::text ||
          '. Project Latitude: ' || round(v_project.latitude::numeric, 5)::text ||
          ', Project Longitude: ' || round(v_project.longitude::numeric, 5)::text ||
          '. Device accuracy: ' || coalesce(round(p_accuracy_meters::numeric, 1)::text, 'n/a') ||
          ' m. Re-verify the project location, then try again.';
      else
        v_reason :=
          'You are approximately ' ||
          round(coalesce(v_distance, -1))::text ||
          ' m from the verified project location. The allowed radius is ' ||
          round(v_radius)::text ||
          ' m. Move closer to the job site and retry, or submit an exception request.';
      end if;
    else
      v_result := 'approved';
      v_reason := null;
    end if;
  end if;

  select * into v_open
  from public.attendance_records
  where user_id = v_uid and clock_out_time is null
  order by clock_in_time desc
  limit 1;

  if v_result = 'approved' then
    if p_action = 'WORK_STARTED' then
      if v_open.id is not null then
        v_result := 'rejected_invalid_transition';
        v_reason := 'Already clocked in. End the current session before starting a new one.';
      end if;
    elsif p_action = 'BREAK_STARTED' then
      if v_open.id is null or v_open.workflow_status is distinct from 'working' then
        v_result := 'rejected_invalid_transition';
        v_reason := 'Start break is only allowed while working.';
      elsif v_open.project_id is distinct from p_project_id then
        v_result := 'rejected_invalid_transition';
        v_reason := 'Break must be recorded for the same project as your clock-in.';
      end if;
    elsif p_action = 'BREAK_ENDED' then
      if v_open.id is null or v_open.workflow_status is distinct from 'on_break' then
        v_result := 'rejected_invalid_transition';
        v_reason := 'End break is only allowed while on break.';
      elsif v_open.project_id is distinct from p_project_id then
        v_result := 'rejected_invalid_transition';
        v_reason := 'Break must be recorded for the same project as your clock-in.';
      end if;
    elsif p_action = 'WORK_ENDED' then
      if v_open.id is null or v_open.workflow_status is distinct from 'working' then
        v_result := 'rejected_invalid_transition';
        v_reason := case
          when v_open.workflow_status = 'on_break' then 'End your break before clocking out.'
          else 'Clock out is only allowed while working.'
        end;
      elsif v_open.project_id is distinct from p_project_id then
        v_result := 'rejected_invalid_transition';
        v_reason := 'Clock out must use the same project as your clock-in.';
      elsif public.closeout_blocks_work_ended(v_uid, p_project_id) then
        v_result := 'rejected_project_closeout_required';
        v_reason := 'PROJECT CLOSEOUT REQUIRED. Before clocking out, complete the Daily Update, Next Workday Plan, and Materials / Tools Needed.';
      end if;
    end if;
  end if;

  insert into public.attendance_attempts (
    organization_id, user_id, project_id, attendance_record_id, action,
    server_timestamp, employee_latitude, employee_longitude, device_accuracy_meters,
    project_latitude, project_longitude, calculated_distance_meters,
    authorized_radius_meters, max_accuracy_meters, validation_result, rejection_reason,
    session_id, device_info, idempotency_key
  ) values (
    v_profile.organization_id, v_uid, p_project_id, v_open.id, p_action,
    v_now, p_latitude, p_longitude, p_accuracy_meters,
    v_project.latitude, v_project.longitude, v_distance,
    v_radius, v_max_accuracy, v_result, v_reason,
    p_session_id, p_device_info, p_idempotency_key
  )
  returning id into v_attempt_id;

  if v_result is distinct from 'approved' then
    return jsonb_build_object(
      'ok', false,
      'validation_result', v_result,
      'rejection_reason', v_reason,
      'attempt_id', v_attempt_id,
      'distance_meters', v_distance,
      'authorized_radius_meters', v_radius,
      'max_accuracy_meters', v_max_accuracy,
      'employee_latitude', p_latitude,
      'employee_longitude', p_longitude,
      'project_latitude', v_project.latitude,
      'project_longitude', v_project.longitude,
      'allow_exception_request', v_result in (
        'rejected_outside_geofence',
        'rejected_poor_accuracy',
        'rejected_location_unavailable',
        'rejected_project_unverified'
      ),
      'closeout_required', v_result = 'rejected_project_closeout_required',
      'project_id', p_project_id
    );
  end if;

  if p_action = 'WORK_STARTED' then
    insert into public.attendance_records (
      organization_id, user_id, project_id, clock_in_time,
      workflow_status, break_seconds, geofence_enforced
    ) values (
      v_profile.organization_id, v_uid, p_project_id, v_now,
      'working', 0, true
    )
    returning * into v_open;
    v_record_id := v_open.id;

  elsif p_action = 'BREAK_STARTED' then
    update public.attendance_records
    set workflow_status = 'on_break',
        active_break_started_at = v_now,
        updated_at = v_now
    where id = v_open.id
    returning * into v_open;
    v_record_id := v_open.id;

  elsif p_action = 'BREAK_ENDED' then
    v_break_seconds := coalesce(v_open.break_seconds, 0)
      + extract(epoch from (v_now - v_open.active_break_started_at));
    update public.attendance_records
    set workflow_status = 'working',
        break_seconds = v_break_seconds,
        active_break_started_at = null,
        updated_at = v_now
    where id = v_open.id
    returning * into v_open;
    v_record_id := v_open.id;

  elsif p_action = 'WORK_ENDED' then
    v_elapsed_seconds := extract(epoch from (v_now - v_open.clock_in_time));
    v_break_seconds := coalesce(v_open.break_seconds, 0);
    v_paid_hours := round(((v_elapsed_seconds - v_break_seconds) / 3600.0)::numeric, 2);
    update public.attendance_records
    set clock_out_time = v_now,
        workflow_status = 'completed',
        total_hours = round((v_elapsed_seconds / 3600.0)::numeric, 2),
        paid_hours = greatest(v_paid_hours, 0),
        active_break_started_at = null,
        updated_at = v_now
    where id = v_open.id
    returning * into v_open;
    v_record_id := v_open.id;
  end if;

  insert into public.attendance_events (
    organization_id, attendance_record_id, user_id, project_id, action,
    server_timestamp, employee_latitude, employee_longitude, device_accuracy_meters,
    project_latitude, project_longitude, calculated_distance_meters,
    authorized_radius_meters, validation_result, session_id, device_info
  ) values (
    v_profile.organization_id, v_record_id, v_uid, p_project_id, p_action,
    v_now, p_latitude, p_longitude, p_accuracy_meters,
    v_project.latitude, v_project.longitude, v_distance,
    v_radius, 'approved', p_session_id, p_device_info
  )
  returning id into v_event_id;

  update public.attendance_attempts
  set attendance_record_id = v_record_id
  where id = v_attempt_id;

  return jsonb_build_object(
    'ok', true,
    'validation_result', 'approved',
    'attempt_id', v_attempt_id,
    'event_id', v_event_id,
    'attendance_record_id', v_record_id,
    'workflow_status', v_open.workflow_status,
    'server_timestamp', v_now,
    'distance_meters', v_distance,
    'paid_hours', v_open.paid_hours,
    'break_seconds', v_open.break_seconds,
    'total_hours', v_open.total_hours
  );
end;
$$;



-- ---------------------------------------------------------------------------
-- Rollback (manual)
-- ---------------------------------------------------------------------------
-- drop function if exists public.override_daily_project_closeout(uuid, text, date, uuid);
-- drop function if exists public.complete_daily_project_closeout(uuid, text, text, text, boolean, text, boolean, text, boolean, uuid, date);
-- drop function if exists public.clear_daily_update_responsible(uuid, date);
-- drop function if exists public.set_daily_update_responsible(uuid, uuid, date);
-- drop function if exists public.closeout_blocks_work_ended(uuid, uuid);
-- drop function if exists public.daily_closeout_is_satisfied(public.daily_project_closeouts);
-- drop function if exists public.app_work_date(timestamptz);
-- drop table if exists public.daily_project_closeouts;
-- Re-apply the prior record_attendance_action body from
-- 20260335000000_fix_geofence_longitude_sanity.sql (without the closeout gate).
-- Enum value rejected_project_closeout_required cannot be removed safely; leave it.
