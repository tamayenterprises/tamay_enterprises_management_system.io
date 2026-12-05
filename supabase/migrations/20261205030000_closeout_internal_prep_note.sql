-- Daily Project Closeout: link an internal Next Workday Prep project_note.
--
-- Prep fields stay on daily_project_closeouts. This adds
-- internal_project_note_id so the staff-visible Project Update representation
-- can be created once and updated without duplicates.
--
-- ADDITIVE. Safe to re-run. Do NOT apply to Production until Carlos reviews.

alter table public.daily_project_closeouts
  add column if not exists internal_project_note_id uuid
    references public.project_notes (id) on delete set null;

comment on column public.daily_project_closeouts.internal_project_note_id is
  'Staff-only Next Workday Prep project_notes row (visible_to_client must stay false).';

-- Recreate complete RPC with optional internal prep note link.
drop function if exists public.complete_daily_project_closeout(
  uuid, text, text, text, boolean, text, boolean, text, boolean, uuid, date
);
drop function if exists public.complete_daily_project_closeout(
  uuid, text, text, text, boolean, text, boolean, text, boolean, uuid, uuid, date
);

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
  p_internal_project_note_id uuid default null,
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
  v_prep_visible boolean;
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

  if p_internal_project_note_id is not null then
    select coalesce(n.visible_to_client, false) into v_prep_visible
    from public.project_notes n
    where n.id = p_internal_project_note_id and n.project_id = p_project_id;
    if not found then
      raise exception 'Internal prep project note was not found for this project';
    end if;
    if v_prep_visible then
      raise exception 'Internal Next Workday Prep note must have Visible to Client off';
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
      internal_project_note_id = coalesce(p_internal_project_note_id, internal_project_note_id),
      completed_at = coalesce(completed_at, now()),
      completed_by = coalesce(completed_by, v_uid),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.complete_daily_project_closeout(
  uuid, text, text, text, boolean, text, boolean, text, boolean, uuid, uuid, date
) from public, anon;
grant execute on function public.complete_daily_project_closeout(
  uuid, text, text, text, boolean, text, boolean, text, boolean, uuid, uuid, date
) to authenticated;

-- ---------------------------------------------------------------------------
-- Rollback (manual)
-- ---------------------------------------------------------------------------
-- alter table public.daily_project_closeouts drop column if exists internal_project_note_id;
-- Recreate complete_daily_project_closeout(...) from 20261205010000_daily_project_closeouts.sql
