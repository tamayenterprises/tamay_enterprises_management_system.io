import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  useClearDailyUpdateResponsible,
  useOverrideDailyProjectCloseout,
  useProjectDailyCloseout,
  useSetDailyUpdateResponsible,
} from '@/features/data/hooks'
import { useWorkSchedule } from '@/features/schedule/hooks'
import {
  closeoutStatus,
  closeoutStatusLabel,
  easternWorkDateKey,
} from '@/lib/daily-project-closeout'
import { formatRelative, fullName } from '@/lib/utils'
import type { ProjectAssignment } from '@/types/database'

const NONE_VALUE = '__none__'

/** @deprecated Prefer ManagementCloseoutStatusCard — responsibility is set from today's scheduled crew. */
export function DailyUpdateResponsibleControls({
  projectId: _projectId,
  assignment: _assignment,
}: {
  projectId: string
  assignment: ProjectAssignment
}) {
  return null
}

export function ManagementCloseoutStatusCard({
  projectId,
  assignments,
}: {
  projectId: string
  assignments: ProjectAssignment[]
}) {
  const today = easternWorkDateKey()
  const { data: closeout } = useProjectDailyCloseout(projectId)
  const { data: dayEntries = [], isLoading: scheduleLoading } = useWorkSchedule(today, today)
  const setResponsible = useSetDailyUpdateResponsible()
  const clearResponsible = useClearDailyUpdateResponsible()
  const override = useOverrideDailyProjectCloseout()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const status = closeoutStatus(closeout)
  const responsible = closeout?.responsible
  const busy = setResponsible.isPending || clearResponsible.isPending

  const todaysCrew = useMemo(() => {
    const byProfile = new Map<
      string,
      { profileId: string; label: string }
    >()
    for (const entry of dayEntries) {
      if (entry.project_id !== projectId) continue
      for (const assignee of entry.assignees ?? []) {
        if (!assignee.profile_id || byProfile.has(assignee.profile_id)) continue
        const profile = assignee.profile
        if (profile?.role === 'client') continue
        byProfile.set(assignee.profile_id, {
          profileId: assignee.profile_id,
          label: profile
            ? fullName(profile.first_name, profile.last_name)
            : 'Worker',
        })
      }
    }
    return Array.from(byProfile.values()).sort((a, b) => a.label.localeCompare(b.label))
  }, [dayEntries, projectId])

  const todaysCrewIds = useMemo(
    () => new Set(todaysCrew.map((row) => row.profileId)),
    [todaysCrew],
  )

  const responsibleId = closeout?.responsible_profile_id ?? null
  const responsibleNotOnTodaysCrew =
    Boolean(responsibleId) && !todaysCrewIds.has(responsibleId!)

  // Fallback labels from project assignments if schedule profile join is thin.
  const assignmentNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of assignments) {
      if (!row.profile || row.profile.role === 'client') continue
      map.set(row.profile_id, fullName(row.profile.first_name, row.profile.last_name))
    }
    return map
  }, [assignments])

  return (
    <>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Today&apos;s Daily Closeout</CardTitle>
          <p className="text-xs text-muted-foreground">{today}</p>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Today&apos;s Crew
            </p>
            {scheduleLoading ? (
              <p className="text-muted-foreground">Loading schedule…</p>
            ) : todaysCrew.length === 0 ? (
              <p className="text-muted-foreground">
                No workers scheduled for this project today. Assign crew on the Management Schedule
                first.
              </p>
            ) : (
              <ul className="mt-1 space-y-0.5">
                {todaysCrew.map((row) => (
                  <li key={row.profileId}>{row.label}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`closeout-responsible-${projectId}`}>
              Today&apos;s Closeout Responsible
            </Label>
            <Select
              value={responsibleId ?? NONE_VALUE}
              disabled={busy || todaysCrew.length === 0}
              onValueChange={async (value) => {
                try {
                  if (value === NONE_VALUE) {
                    await clearResponsible.mutateAsync({ projectId })
                    toast.success('Daily Closeout Responsible cleared')
                    return
                  }
                  await setResponsible.mutateAsync({
                    projectId,
                    profileId: value,
                  })
                  toast.success('Daily Closeout Responsible assigned')
                } catch (error) {
                  toast.error(
                    error instanceof Error ? error.message : 'Could not update responsibility',
                  )
                }
              }}
            >
              <SelectTrigger id={`closeout-responsible-${projectId}`} className="min-h-11">
                <SelectValue placeholder="Select from today's crew" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE_VALUE}>Not assigned</SelectItem>
                {todaysCrew.map((row) => (
                  <SelectItem key={row.profileId} value={row.profileId}>
                    {row.label}
                  </SelectItem>
                ))}
                {responsibleNotOnTodaysCrew && responsibleId ? (
                  <SelectItem value={responsibleId} disabled>
                    {(responsible
                      ? fullName(responsible.first_name, responsible.last_name)
                      : assignmentNameById.get(responsibleId) || 'Current assignee') +
                      ' (not scheduled today)'}
                  </SelectItem>
                ) : null}
              </SelectContent>
            </Select>
            {responsibleNotOnTodaysCrew ? (
              <p className="text-xs text-muted-foreground">
                Current responsible is not on today&apos;s schedule. Choose someone from today&apos;s
                crew, or clear.
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Closeout status
            </p>
            <Badge variant="outline">{closeoutStatusLabel(status)}</Badge>
          </div>

          {status === 'complete' && closeout?.completed_at ? (
            <p className="text-xs text-muted-foreground">
              Completed {formatRelative(closeout.completed_at)}
            </p>
          ) : null}

          {status === 'override' && closeout ? (
            <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs">
              <p>Override: {closeout.override_reason}</p>
              <p className="text-muted-foreground">
                {closeout.override_approver
                  ? fullName(
                      closeout.override_approver.first_name,
                      closeout.override_approver.last_name,
                    )
                  : 'Manager'}
                {closeout.override_at ? ` · ${formatRelative(closeout.override_at)}` : ''}
              </p>
            </div>
          ) : null}

          {status === 'pending' ? (
            <Button
              size="sm"
              variant="outline"
              className="min-h-11 w-full sm:w-auto"
              onClick={() => setOpen(true)}
            >
              Allow clock out without closeout
            </Button>
          ) : null}
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Allow clock out without project closeout</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Emergency override only. The employee will be able to clock out without completing
              today&apos;s closeout.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="closeout-override-reason">Reason</Label>
              <Textarea
                id="closeout-override-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Emergency departure, sick, reassigned, device issue…"
                rows={3}
              />
            </div>
            <Button
              className="min-h-11 w-full"
              disabled={override.isPending || reason.trim().length < 3}
              onClick={async () => {
                try {
                  await override.mutateAsync({
                    projectId,
                    reason: reason.trim(),
                    profileId: closeout?.responsible_profile_id,
                  })
                  toast.success('Clock-out override recorded')
                  setReason('')
                  setOpen(false)
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Override failed')
                }
              }}
            >
              {override.isPending ? 'Saving…' : 'Confirm override'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
