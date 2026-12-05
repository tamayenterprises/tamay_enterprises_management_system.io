import { describe, expect, it } from 'vitest'
import {
  buildCloseoutUpdateContent,
  closeoutStatus,
  closeoutStatusLabel,
  formatBringList,
  isCloseoutFormComplete,
  isCloseoutGateRejection,
  isCloseoutSatisfied,
  validateCloseoutForm,
} from './daily-project-closeout'

describe('daily project closeout helpers', () => {
  it('requires work, next plan, and materials/tools or none checkboxes', () => {
    expect(
      validateCloseoutForm({
        workCompleted: '',
        nextWorkdayPlan: '',
        materialsNeeded: '',
        noMaterialsNeeded: false,
        toolsNeeded: '',
        noToolsNeeded: false,
        issuesNotes: '',
        noIssues: false,
      }),
    ).toEqual(['work_completed', 'next_workday_plan', 'materials', 'tools'])

    expect(
      isCloseoutFormComplete({
        workCompleted: 'Installed cabinets',
        nextWorkdayPlan: 'Crown molding',
        materialsNeeded: '',
        noMaterialsNeeded: true,
        toolsNeeded: '',
        noToolsNeeded: true,
        issuesNotes: '',
        noIssues: true,
      }),
    ).toBe(true)
  })

  it('maps status labels for management', () => {
    expect(closeoutStatus(null)).toBe('unassigned')
    expect(closeoutStatus({ responsible_profile_id: 'a' })).toBe('pending')
    expect(closeoutStatus({ responsible_profile_id: 'a', completed_at: '2026-12-04T12:00:00Z' })).toBe(
      'complete',
    )
    expect(closeoutStatus({ responsible_profile_id: 'a', override_at: '2026-12-04T12:00:00Z' })).toBe(
      'override',
    )
    expect(closeoutStatusLabel('pending')).toBe('Pending')
  })

  it('treats override or completion as satisfied for the clock-out gate', () => {
    expect(isCloseoutSatisfied({ completed_at: 'x' })).toBe(true)
    expect(isCloseoutSatisfied({ override_at: 'x' })).toBe(true)
    expect(isCloseoutSatisfied({})).toBe(false)
  })

  it('builds bring list and project-update content without inventing required issues', () => {
    expect(
      formatBringList({
        materials_needed: 'screws\nsilicone',
        tools_needed: null,
        no_tools_needed: true,
      }),
    ).toEqual(['screws', 'silicone', 'No additional tools needed'])

    const content = buildCloseoutUpdateContent({
      workCompleted: 'Base cabinets',
      nextWorkdayPlan: 'Wall cabinets',
      materialsNeeded: '',
      noMaterialsNeeded: true,
      toolsNeeded: 'nailer',
      noToolsNeeded: false,
      issuesNotes: '',
      noIssues: true,
    })
    expect(content).toContain('Completed: Base cabinets')
    expect(content).toContain('Materials: none needed')
    expect(content).toContain('Issues: none to report')
  })

  it('detects server closeout gate rejections', () => {
    expect(
      isCloseoutGateRejection({ validation_result: 'rejected_project_closeout_required' }),
    ).toBe(true)
    expect(isCloseoutGateRejection({ closeout_required: true })).toBe(true)
    expect(isCloseoutGateRejection({ validation_result: 'rejected_outside_geofence' })).toBe(false)
  })
})
