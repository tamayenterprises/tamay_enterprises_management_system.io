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
}

export type CloseoutValidationError =
  | 'work_completed'
  | 'next_workday_plan'
  | 'materials'
  | 'tools'

const CLOCK_IN_REMINDER =
  'You are responsible for today’s project closeout.\n\nBefore clocking out, complete the Daily Update and record the materials/tools needed for the next workday.'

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

export function formatBringList(row: {
  materials_needed?: string | null
  no_materials_needed?: boolean | null
  tools_needed?: string | null
  no_tools_needed?: boolean | null
}): string[] {
  const items: string[] = []
  if (row.no_materials_needed) {
    items.push('No materials needed')
  } else if (trimText(row.materials_needed)) {
    for (const line of trimText(row.materials_needed).split(/\r?\n|;/)) {
      const part = line.trim()
      if (part) items.push(part)
    }
  }
  if (row.no_tools_needed) {
    items.push('No additional tools needed')
  } else if (trimText(row.tools_needed)) {
    for (const line of trimText(row.tools_needed).split(/\r?\n|;/)) {
      const part = line.trim()
      if (part) items.push(part)
    }
  }
  return items
}

export function buildCloseoutUpdateContent(input: CloseoutFormInput): string {
  const lines = [
    'Daily project closeout',
    '',
    `Completed: ${trimText(input.workCompleted)}`,
    '',
    `Next: ${trimText(input.nextWorkdayPlan)}`,
  ]
  if (input.noMaterialsNeeded) {
    lines.push('', 'Materials: none needed')
  } else if (trimText(input.materialsNeeded)) {
    lines.push('', `Materials: ${trimText(input.materialsNeeded)}`)
  }
  if (input.noToolsNeeded) {
    lines.push('', 'Tools: none additional needed')
  } else if (trimText(input.toolsNeeded)) {
    lines.push('', `Tools: ${trimText(input.toolsNeeded)}`)
  }
  if (input.noIssues) {
    lines.push('', 'Issues: none to report')
  } else if (trimText(input.issuesNotes)) {
    lines.push('', `Notes: ${trimText(input.issuesNotes)}`)
  }
  return lines.join('\n')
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
