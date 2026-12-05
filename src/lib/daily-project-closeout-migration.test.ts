import { describe, expect, it } from 'vitest'
import migrationSql from '../../supabase/migrations/20261205010000_daily_project_closeouts.sql?raw'

const sql = migrationSql.toLowerCase().replace(/--.*$/gm, '').replace(/\s+/g, ' ')

function functionBody(name: string) {
  const start = sql.indexOf(`function public.${name}(`)
  expect(start).toBeGreaterThan(-1)
  const open = sql.indexOf('$$', start)
  return sql.slice(open, sql.indexOf('$$', open + 2))
}

describe('daily project closeouts migration', () => {
  it('creates one closeout row per project + work date with required fields', () => {
    expect(sql).toContain('create table if not exists public.daily_project_closeouts')
    expect(sql).toContain('constraint daily_project_closeouts_unique unique (project_id, work_date)')
    for (const column of [
      'responsible_profile_id',
      'work_completed',
      'next_workday_plan',
      'materials_needed',
      'no_materials_needed',
      'tools_needed',
      'no_tools_needed',
      'issues_notes',
      'no_issues',
      'project_note_id',
      'completed_at',
      'override_at',
      'override_by',
      'override_reason',
    ]) {
      expect(sql).toContain(column)
    }
  })

  it('adds a dedicated attendance rejection for incomplete closeout', () => {
    expect(sql).toContain("add value if not exists 'rejected_project_closeout_required'")
    expect(sql).toContain('closeout_blocks_work_ended')
    const attendance = functionBody('record_attendance_action')
    expect(attendance).toContain('closeout_blocks_work_ended')
    expect(attendance).toContain('rejected_project_closeout_required')
    expect(attendance).toContain("'closeout_required'")
  })

  it('exposes management assign, employee complete, and management override RPCs', () => {
    expect(sql).toContain('function public.set_daily_update_responsible(')
    expect(sql).toContain('function public.clear_daily_update_responsible(')
    expect(sql).toContain('function public.complete_daily_project_closeout(')
    expect(sql).toContain('function public.override_daily_project_closeout(')

    const complete = functionBody('complete_daily_project_closeout')
    expect(complete).toContain('work completed today is required')
    expect(complete).toContain('next workday plan is required')
    expect(complete).toContain('no materials needed')
    expect(complete).toContain('no additional tools needed')

    const override = functionBody('override_daily_project_closeout')
    expect(override).toContain('only management can override')
    expect(override).toContain('cannot override your own')
  })

  it('keeps photos on project_notes instead of a parallel storage table', () => {
    expect(sql).toContain('project_note_id uuid references public.project_notes')
    expect(sql).not.toMatch(/create table if not exists public\.daily_project_closeout_photos/)
  })

  it('uses America/New_York work dates like attendance', () => {
    expect(sql).toContain("timezone('america/new_york'")
  })
})
