import { describe, expect, it } from 'vitest'
import panelSource from './management-closeout-panel.tsx?raw'
import detailSource from '../../pages/project-detail.tsx?raw'
import dashboardSource from './closeout-dashboard-card.tsx?raw'

describe('Project Detail closeout responsible picker', () => {
  it('limits Project Detail responsible selection to today scheduled crew', () => {
    expect(panelSource).toContain('useWorkSchedule')
    expect(panelSource).toContain("Today&apos;s Crew")
    expect(panelSource).toContain("Today&apos;s Closeout Responsible")
    expect(panelSource).toContain('todaysCrew')
    expect(panelSource).toContain('setResponsible.mutateAsync')
    expect(detailSource).not.toContain('DailyUpdateResponsibleControls')
  })

  it('keeps dashboard reminder scoped so other-project responsibility is reminder-only', () => {
    expect(dashboardSource).toContain('DAILY CLOSEOUT ASSIGNMENT')
    expect(dashboardSource).toContain('Reminder only while you are clocked into another project')
    expect(dashboardSource).toContain('Clock Out stays blocked until this closeout')
  })
})
