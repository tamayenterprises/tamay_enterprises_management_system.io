import { describe, expect, it } from 'vitest'
import clockSource from './clock-card.tsx?raw'
import hooksSource from './hooks.ts?raw'
import {
  closeoutChecklistFromRow,
  isCloseoutGateRejection,
  isCloseoutSatisfied,
} from '@/lib/daily-project-closeout'

describe('closeout clock-out gate client enforcement', () => {
  it('refetches closeouts and opens the gate before WORK_ENDED', () => {
    expect(clockSource).toContain("action === 'WORK_ENDED'")
    expect(clockSource).toContain('refetchCloseouts')
    expect(clockSource).toContain('openCloseoutGate')
    expect(clockSource).toContain('pendingClockOutAfterCloseoutRef')
    expect(clockSource).toContain("runAction('WORK_ENDED', { skipConfirm: true })")
    expect(clockSource).toContain("rpc('closeout_blocks_work_ended'")
    expect(clockSource).toContain('p_as_of')
    expect(clockSource).toContain('serverBlocks')
  })

  it('maps trigger/RPC closeout errors into a structured gate rejection', () => {
    expect(hooksSource).toContain('project closeout required')
    expect(hooksSource).toContain('rejected_project_closeout_required')
    expect(hooksSource).toContain('closeout_required: true')
    expect(hooksSource).toContain('allowExceptionRequest = false')
  })

  it('checklist cases for incomplete materials/tools and completed/override satisfaction', () => {
    expect(
      closeoutChecklistFromRow({
        work_completed: 'done',
        next_workday_plan: 'next',
        no_materials_needed: true,
        tools_needed: null,
        no_tools_needed: false,
      }),
    ).toEqual({
      workCompleted: true,
      nextWorkdayPlan: true,
      materials: true,
      tools: false,
    })

    expect(isCloseoutSatisfied({ completed_at: 'x' })).toBe(true)
    expect(isCloseoutSatisfied({ override_at: 'x' })).toBe(true)
    expect(isCloseoutSatisfied({})).toBe(false)
    expect(
      isCloseoutGateRejection({ validation_result: 'rejected_project_closeout_required' }),
    ).toBe(true)
  })
})
