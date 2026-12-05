import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useMyOpenAttendance } from '@/features/attendance/hooks'
import { useMyDailyCloseoutsToday } from '@/features/data/hooks'
import { ProjectCloseoutForm } from '@/features/closeout/closeout-form'
import { isCloseoutSatisfied } from '@/lib/daily-project-closeout'

export function CloseoutDashboardCard() {
  const { data: rows = [], isLoading, isError } = useMyDailyCloseoutsToday()
  const { data: openRecord } = useMyOpenAttendance()
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null)

  if (isLoading || isError || rows.length === 0) return null

  const active = rows.find((row) => row.project_id === activeProjectId)
  const openProjectId = openRecord?.project_id ?? null

  return (
    <>
      <div className="space-y-2">
        {rows.map((row) => {
          const done = isCloseoutSatisfied(row)
          const name = row.project?.name ?? 'Project'
          const isCurrentClockIn = openProjectId === row.project_id
          const reminderOnly =
            Boolean(openProjectId) && !isCurrentClockIn && !done
          return (
            <Card key={row.id} className="border-accent/40">
              <CardHeader className="pb-2">
                <CardTitle className="text-base tracking-wide">DAILY CLOSEOUT ASSIGNMENT</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p>
                  You are responsible for:{' '}
                  <span className="font-semibold text-primary">{name}</span>
                </p>
                {done ? (
                  <p className="text-sm font-medium text-primary">Status: Complete</p>
                ) : (
                  <>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Status: Pending
                    </p>
                    {reminderOnly ? (
                      <p className="text-xs text-muted-foreground">
                        Reminder only while you are clocked into another project. Clock Out from that
                        other project is not blocked by this assignment.
                      </p>
                    ) : isCurrentClockIn ? (
                      <p className="text-xs text-muted-foreground">
                        You are clocked into this project. Clock Out stays blocked until this closeout
                        is complete.
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Complete this closeout before clocking out of this project.
                      </p>
                    )}
                    <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                      <Button
                        size="sm"
                        className="min-h-11 w-full sm:w-auto"
                        onClick={() => setActiveProjectId(row.project_id)}
                      >
                        Complete Daily Closeout
                      </Button>
                      <Button asChild size="sm" variant="outline" className="min-h-11 w-full sm:w-auto">
                        <Link to={`/projects/${row.project_id}`}>Open project</Link>
                      </Button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>

      {active ? (
        <ProjectCloseoutForm
          projectId={active.project_id}
          projectName={active.project?.name}
          open={Boolean(activeProjectId)}
          onOpenChange={(next) => {
            if (!next) setActiveProjectId(null)
          }}
        />
      ) : null}
    </>
  )
}
