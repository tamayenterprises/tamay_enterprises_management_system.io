/** Daily Project Closeout — client helpers (validation + status labels). */

export type CloseoutStatus = 'pending' | 'complete' | 'override' | 'unassigned'

export type CloseoutFormInput = {
  workCompleted: string
  nextWorkdayPlan: string
  materialsNeeded: string
  noMaterialsNeeded: boolean
  toolsNeeded: string
  noToolsNeeded: boolean
  issuesNotes: string
  noIssues: boolean
  visibleToClient: boolean
  requiresAttention: boolean
}

export type CloseoutValidationError =
  | 'work_completed'
  | 'next_workday_plan'
  | 'materials'
  | 'tools'

export type CloseoutChecklist = {
  workCompleted: boolean
  nextWorkdayPlan: boolean
  materials: boolean
  tools: boolean
}

const CLOCK_IN_REMINDER =
  "You are responsible for today's Daily Project Closeout.\n\nBefore clocking out, complete the Daily Project Update and Next Workday Prep."

export const CLOSEOUT_CLOCK_IN_REMINDER = CLOCK_IN_REMINDER

export function easternWorkDateKey(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at)
}

export function trimText(value: string | null | undefined): string {
  return (value ?? '').trim()
}

export function validateCloseoutForm(input: CloseoutFormInput): CloseoutValidationError[] {
  const errors: CloseoutValidationError[] = []
  if (!trimText(input.workCompleted)) errors.push('work_completed')
  if (!trimText(input.nextWorkdayPlan)) errors.push('next_workday_plan')
  if (!input.noMaterialsNeeded && !trimText(input.materialsNeeded)) errors.push('materials')
  if (!input.noToolsNeeded && !trimText(input.toolsNeeded)) errors.push('tools')
  return errors
}

export function isCloseoutFormComplete(input: CloseoutFormInput): boolean {
  return validateCloseoutForm(input).length === 0
}

export function closeoutChecklistFromForm(input: CloseoutFormInput): CloseoutChecklist {
  return {
    workCompleted: Boolean(trimText(input.workCompleted)),
    nextWorkdayPlan: Boolean(trimText(input.nextWorkdayPlan)),
    materials: Boolean(input.noMaterialsNeeded || trimText(input.materialsNeeded)),
    tools: Boolean(input.noToolsNeeded || trimText(input.toolsNeeded)),
  }
}

export function closeoutChecklistFromRow(row: {
  work_completed?: string | null
  next_workday_plan?: string | null
  materials_needed?: string | null
  no_materials_needed?: boolean | null
  tools_needed?: string | null
  no_tools_needed?: boolean | null
  completed_at?: string | null
} | null | undefined): CloseoutChecklist {
  if (row?.completed_at) {
    return { workCompleted: true, nextWorkdayPlan: true, materials: true, tools: true }
  }
  return {
    workCompleted: Boolean(trimText(row?.work_completed)),
    nextWorkdayPlan: Boolean(trimText(row?.next_workday_plan)),
    materials: Boolean(row?.no_materials_needed || trimText(row?.materials_needed)),
    tools: Boolean(row?.no_tools_needed || trimText(row?.tools_needed)),
  }
}

export function closeoutStatus(row: {
  responsible_profile_id?: string | null
  completed_at?: string | null
  override_at?: string | null
} | null | undefined): CloseoutStatus {
  if (!row?.responsible_profile_id) return 'unassigned'
  if (row.completed_at) return 'complete'
  if (row.override_at) return 'override'
  return 'pending'
}

export function closeoutStatusLabel(status: CloseoutStatus): string {
  switch (status) {
    case 'complete':
      return 'Complete'
    case 'override':
      return 'Override'
    case 'pending':
      return 'Pending'
    case 'unassigned':
      return 'Unassigned'
  }
}

export function isCloseoutSatisfied(row: {
  completed_at?: string | null
  override_at?: string | null
} | null | undefined): boolean {
  return Boolean(row?.completed_at || row?.override_at)
}

function splitLines(value: string): string[] {
  return value
    .split(/\r?\n|;/)
    .map((line) => line.trim())
    .filter(Boolean)
}

export function formatMaterialsList(row: {
  materials_needed?: string | null
  no_materials_needed?: boolean | null
}): string[] {
  if (row.no_materials_needed) return ['No materials needed']
  if (!trimText(row.materials_needed)) return []
  return splitLines(trimText(row.materials_needed))
}

export function formatToolsList(row: {
  tools_needed?: string | null
  no_tools_needed?: boolean | null
}): string[] {
  if (row.no_tools_needed) return ['No additional tools needed']
  if (!trimText(row.tools_needed)) return []
  return splitLines(trimText(row.tools_needed))
}

/** @deprecated Prefer formatMaterialsList + formatToolsList for handoff display. */
export function formatBringList(row: {
  materials_needed?: string | null
  no_materials_needed?: boolean | null
  tools_needed?: string | null
  no_tools_needed?: boolean | null
}): string[] {
  return [...formatMaterialsList(row), ...formatToolsList(row)]
}

/** Client-visible Project Update body — Daily Project Update only (no prep). */
export function buildDailyProjectUpdateContent(input: {
  workCompleted: string
  nextWorkdayPlan: string
}): string {
  return [
    'Daily Project Update',
    '',
    `Completed: ${trimText(input.workCompleted)}`,
    '',
    `Next: ${trimText(input.nextWorkdayPlan)}`,
  ].join('\n')
}

function bulletLines(value: string): string[] {
  return splitLines(value).map((line) => `• ${line}`)
}

/**
 * Staff-only Project Update body for Next Workday Prep.
 * Always includes Materials / Tools / Internal Notes sections so the next crew
 * can see that prep was reviewed (including explicit “none needed”).
 */
export function buildNextWorkdayPrepContent(input: {
  materialsNeeded?: string | null
  noMaterialsNeeded?: boolean
  toolsNeeded?: string | null
  noToolsNeeded?: boolean
  issuesNotes?: string | null
  noIssues?: boolean
}): string {
  const materialsBlock = input.noMaterialsNeeded
    ? ['No materials needed.']
    : bulletLines(trimText(input.materialsNeeded))
  const toolsBlock = input.noToolsNeeded
    ? ['No additional tools needed.']
    : bulletLines(trimText(input.toolsNeeded))
  const notesBlock = input.noIssues
    ? ['No internal issues to report.']
    : trimText(input.issuesNotes)
      ? [trimText(input.issuesNotes)]
      : ['No internal issues to report.']

  return [
    'NEXT WORKDAY PREP',
    '',
    'Materials Needed',
    ...(materialsBlock.length ? materialsBlock : ['No materials needed.']),
    '',
    'Tools Needed',
    ...(toolsBlock.length ? toolsBlock : ['No additional tools needed.']),
    '',
    'Internal Notes',
    ...notesBlock,
  ].join('\n')
}

/** @deprecated Use buildDailyProjectUpdateContent so prep stays internal. */
export function buildCloseoutUpdateContent(input: CloseoutFormInput): string {
  return buildDailyProjectUpdateContent(input)
}

export function isCloseoutGateRejection(result: {
  validation_result?: string | null
  closeout_required?: boolean | null
} | null | undefined): boolean {
  if (!result) return false
  return (
    result.validation_result === 'rejected_project_closeout_required' ||
    result.closeout_required === true
  )
}
