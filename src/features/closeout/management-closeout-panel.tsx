import { useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  useClearDailyUpdateResponsible,
  useOverrideDailyProjectCloseout,
  useProjectDailyCloseout,
  useSetDailyUpdateResponsible,
} from '@/features/data/hooks'
import {
  closeoutStatus,
  closeoutStatusLabel,
  easternWorkDateKey,
} from '@/lib/daily-project-closeout'
import { formatRelative, fullName } from '@/lib/utils'
import type { ProjectAssignment } from '@/types/database'

export function DailyUpdateResponsibleControls({
  projectId,
  assignment,
}: {
  projectId: string
  assignment: ProjectAssignment
}) {
  const { data: closeout } = useProjectDailyCloseout(projectId)
  const setResponsible = useSetDailyUpdateResponsible()
  const clearResponsible = useClearDailyUpdateResponsible()
  const checked = closeout?.responsible_profile_id === assignment.profile_id
  const busy = setResponsible.isPending || clearResponsible.isPending

  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      <input
        type="checkbox"
        className="h-4 w-4 accent-primary"
        checked={checked}
        disabled={busy}
        onChange={async (event) => {
          try {
            if (event.target.checked) {
              await setResponsible.mutateAsync({
                projectId,
                profileId: assignment.profile_id,
              })
              toast.success('Daily Closeout Responsible assigned')
            } else if (checked) {
              await clearResponsible.mutateAsync({ projectId })
              toast.success('Daily Closeout Responsible cleared')
            }
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not update responsibility')
          }
        }}
      />
      Daily Closeout Responsible
    </label>
  )
}

export function ManagementCloseoutStatusCard({
  projectId,
  assignments,
}: {
  projectId: string
  assignments: ProjectAssignment[]
}) {
  const { data: closeout } = useProjectDailyCloseout(projectId)
  const override = useOverrideDailyProjectCloseout()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const status = closeoutStatus(closeout)
  const responsible = closeout?.responsible
  const crew = assignments.filter((row) => row.profile && row.profile.role !== 'client')

  return (
    <>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Today&apos;s Daily Closeout</CardTitle>
          <p className="text-xs text-muted-foreground">{easternWorkDateKey()}</p>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Assigned crew
            </p>
            {crew.length === 0 ? (
              <p className="text-muted-foreground">No workers assigned.</p>
            ) : (
              <ul className="mt-1 space-y-0.5">
                {crew.map((row) => (
                  <li key={row.id}>
                    {row.profile
                      ? fullName(row.profile.first_name, row.profile.last_name)
                      : 'Worker'}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Daily Closeout Responsible
            </p>
            <p>
              {responsible
                ? fullName(responsible.first_name, responsible.last_name)
                : 'Not assigned'}
            </p>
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
              <p>
                Override: {closeout.override_reason}
              </p>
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
