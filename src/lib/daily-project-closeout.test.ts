import { describe, expect, it } from 'vitest'
import {
  buildDailyProjectUpdateContent,
  buildNextWorkdayPrepContent,
  closeoutChecklistFromForm,
  closeoutChecklistFromRow,
  closeoutStatus,
  closeoutStatusLabel,
  formatMaterialsList,
  formatToolsList,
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
        visibleToClient: true,
        requiresAttention: false,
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
        visibleToClient: true,
        requiresAttention: false,
      }),
    ).toBe(true)
  })

  it('keeps Daily Project Update content free of Next Workday Prep', () => {
    const content = buildDailyProjectUpdateContent({
      workCompleted: 'Base cabinets',
      nextWorkdayPlan: 'Wall cabinets',
    })
    expect(content).toContain('Daily Project Update')
    expect(content).toContain('Completed: Base cabinets')
    expect(content).toContain('Next: Wall cabinets')
    expect(content).not.toMatch(/materials|tools|internal/i)
  })

  it('builds staff-only Next Workday Prep content with explicit none-needed values', () => {
    const withItems = buildNextWorkdayPrepContent({
      materialsNeeded: '3" cabinet screws\nWhite silicone',
      noMaterialsNeeded: false,
      toolsNeeded: 'Finish nailer\nLaser',
      noToolsNeeded: false,
      issuesNotes: 'Island needs final leveling.',
      noIssues: false,
    })
    expect(withItems).toContain('NEXT WORKDAY PREP')
    expect(withItems).toContain('Materials Needed')
    expect(withItems).toContain('• 3" cabinet screws')
    expect(withItems).toContain('• White silicone')
    expect(withItems).toContain('Tools Needed')
    expect(withItems).toContain('• Finish nailer')
    expect(withItems).toContain('Internal Notes')
    expect(withItems).toContain('Island needs final leveling.')

    const noneNeeded = buildNextWorkdayPrepContent({
      noMaterialsNeeded: true,
      noToolsNeeded: true,
      noIssues: true,
    })
    expect(noneNeeded).toContain('No materials needed.')
    expect(noneNeeded).toContain('No additional tools needed.')
    expect(noneNeeded).toContain('No internal issues to report.')
  })

  it('builds checklist marks for the clock-out gate', () => {
    expect(
      closeoutChecklistFromForm({
        workCompleted: 'Done',
        nextWorkdayPlan: 'Next',
        materialsNeeded: '',
        noMaterialsNeeded: true,
        toolsNeeded: '',
        noToolsNeeded: false,
        issuesNotes: '',
        noIssues: true,
        visibleToClient: true,
        requiresAttention: false,
      }),
    ).toEqual({
      workCompleted: true,
      nextWorkdayPlan: true,
      materials: true,
      tools: false,
    })

    expect(
      closeoutChecklistFromRow({
        work_completed: 'x',
        next_workday_plan: null,
        no_materials_needed: false,
        materials_needed: null,
        no_tools_needed: true,
      }),
    ).toMatchObject({ workCompleted: true, nextWorkdayPlan: false, materials: false, tools: true })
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

  it('formats materials and tools separately for staff handoff', () => {
    expect(
      formatMaterialsList({
        materials_needed: 'screws\nsilicone',
      }),
    ).toEqual(['screws', 'silicone'])
    expect(formatToolsList({ no_tools_needed: true })).toEqual(['No additional tools needed'])
  })

  it('detects server closeout gate rejections', () => {
    expect(
      isCloseoutGateRejection({ validation_result: 'rejected_project_closeout_required' }),
    ).toBe(true)
    expect(isCloseoutGateRejection({ closeout_required: true })).toBe(true)
    expect(isCloseoutGateRejection({ validation_result: 'rejected_outside_geofence' })).toBe(false)
  })
})
