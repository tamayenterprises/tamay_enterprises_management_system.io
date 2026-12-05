-- Daily Project Closeout: harden Clock Out enforcement.
--
-- Adds a BEFORE UPDATE trigger so clock_out_time cannot be written while the
-- responsible employee's Daily Project Closeout is incomplete. Also strengthens
-- closeout_blocks_work_ended to use the open attendance session work date.
--
-- Management force clock-out of another worker remains allowed.
-- ADDITIVE. Safe to re-run. Do NOT apply to Production until Carlos reviews.

-- ---------------------------------------------------------------------------
-- 1. Replace blocker helper (drop both signatures to avoid overload ambiguity)
-- ---------------------------------------------------------------------------
drop function if exists public.closeout_blocks_work_ended(uuid, uuid);
drop function if exists public.closeout_blocks_work_ended(uuid, uuid, timestamptz);

create or replace function public.closeout_blocks_work_ended(
  p_user_id uuid,
  p_project_id uuid,
  p_as_of timestamptz default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_as_of timestamptz := p_as_of;
  v_session_date date;
  v_today date := public.app_work_date(now());
begin
  if p_user_id is null or p_project_id is null then
    return false;
  end if;

  if v_as_of is null then
    select clock_in_time into v_as_of
    from public.attendance_records
    where user_id = p_user_id and clock_out_time is null
    order by clock_in_time desc
    limit 1;
  end if;

  v_session_date := public.app_work_date(coalesce(v_as_of, now()));

  return exists (
    select 1
    from public.daily_project_closeouts c
    where c.project_id = p_project_id
      and c.responsible_profile_id = p_user_id
      and c.work_date in (v_session_date, v_today)
      and c.completed_at is null
      and c.override_at is null
  );
end;
$$;

revoke all on function public.closeout_blocks_work_ended(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.closeout_blocks_work_ended(uuid, uuid, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Trigger: cannot set clock_out_time while responsible + incomplete
-- ---------------------------------------------------------------------------
create or replace function public.enforce_closeout_before_clock_out()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.clock_out_time is not null
     and old.clock_out_time is null
     and new.project_id is not null
     and new.user_id is not null then
    -- Management can force-clock-out another worker (admin_clock_out_worker).
    if public.has_management_role() and auth.uid() is distinct from new.user_id then
      return new;
    end if;

    if public.closeout_blocks_work_ended(
      new.user_id,
      new.project_id,
      coalesce(old.clock_in_time, now())
    ) then
      raise exception
        'PROJECT CLOSEOUT REQUIRED. Before clocking out, complete the Daily Project Update and Next Workday Prep.'
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists attendance_closeout_gate on public.attendance_records;
create trigger attendance_closeout_gate
  before update on public.attendance_records
  for each row
  execute function public.enforce_closeout_before_clock_out();

-- ---------------------------------------------------------------------------
-- Rollback (manual)
-- ---------------------------------------------------------------------------
-- drop trigger if exists attendance_closeout_gate on public.attendance_records;
-- drop function if exists public.enforce_closeout_before_clock_out();
-- drop function if exists public.closeout_blocks_work_ended(uuid, uuid, timestamptz);
-- Recreate Phase 1 closeout_blocks_work_ended(uuid, uuid) from
-- 20261205010000_daily_project_closeouts.sql if needed.
