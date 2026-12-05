import { describe, expect, it } from 'vitest'
import sql from '../../supabase/migrations/20261205030000_closeout_internal_prep_note.sql?raw'
import formSource from '../features/closeout/closeout-form.tsx?raw'

describe('closeout internal Next Workday Prep note migration', () => {
  it('adds internal_project_note_id and keeps prep notes client-invisible', () => {
    expect(sql).toContain('add column if not exists internal_project_note_id')
    expect(sql).toContain('p_internal_project_note_id uuid default null')
    expect(sql).toContain('Internal Next Workday Prep note must have Visible to Client off')
    expect(sql).toContain('internal_project_note_id = coalesce(p_internal_project_note_id')
  })

  it('closeout form creates a staff-only prep Project Update', () => {
    expect(formSource).toContain('buildNextWorkdayPrepContent')
    expect(formSource).toContain('visibleToClient: false')
    expect(formSource).toContain('internalProjectNoteId')
    expect(formSource).toContain('visible_to_client: false')
  })
})
