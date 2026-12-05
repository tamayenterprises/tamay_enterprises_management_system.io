import { describe, expect, it } from 'vitest'
import migrationSql from '../../supabase/migrations/20261205020000_closeout_clock_out_gate_enforce.sql?raw'

const sql = migrationSql.toLowerCase().replace(/--.*$/gm, '').replace(/\s+/g, ' ')

describe('closeout clock-out gate enforcement migration', () => {
  it('strengthens closeout_blocks_work_ended and checks session + today work dates', () => {
    expect(sql).toContain('create or replace function public.closeout_blocks_work_ended(')
    expect(sql).toContain('p_as_of timestamptz default null')
    expect(sql).toContain('c.work_date in (v_session_date, v_today)')
    expect(sql).toContain('c.completed_at is null')
    expect(sql).toContain('c.override_at is null')
  })

  it('adds a before-update trigger so clock_out_time cannot bypass the gate', () => {
    expect(sql).toContain('create or replace function public.enforce_closeout_before_clock_out()')
    expect(sql).toContain('before update on public.attendance_records')
    expect(sql).toContain('attendance_closeout_gate')
    expect(sql).toContain('project closeout required')
    expect(sql).toContain('has_management_role() and auth.uid() is distinct from new.user_id')
  })
})
