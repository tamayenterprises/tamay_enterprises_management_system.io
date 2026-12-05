import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useMyDailyCloseoutsToday } from '@/features/data/hooks'
import { ProjectCloseoutForm } from '@/features/closeout/closeout-form'
import { isCloseoutSatisfied } from '@/lib/daily-project-closeout'

export function CloseoutDashboardCard() {
  const { data: rows = [], isLoading, isError } = useMyDailyCloseoutsToday()
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null)

  if (isLoading || isError || rows.length === 0) return null

  const active = rows.find((row) => row.project_id === activeProjectId)

  return (
    <>
      <div className="space-y-2">
        {rows.map((row) => {
          const done = isCloseoutSatisfied(row)
          const name = row.project?.name ?? 'Project'
          return (
            <Card key={row.id} className="border-accent/40">
              <CardHeader className="pb-2">
                <CardTitle className="text-base tracking-wide">TODAY&apos;S PROJECT CLOSEOUT</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="font-semibold text-primary">{name}</p>
                {done ? (
                  <p className="text-sm font-medium text-primary">✓ PROJECT CLOSEOUT COMPLETE</p>
                ) : (
                  <>
                    <p>You are responsible for today&apos;s update.</p>
                    <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
                      <li>Daily Update</li>
                      <li>Next Workday Plan</li>
                      <li>Materials / Tools Needed</li>
                    </ul>
                    <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                      <Button
                        size="sm"
                        className="min-h-11 w-full sm:w-auto"
                        onClick={() => setActiveProjectId(row.project_id)}
                      >
                        Complete Project Closeout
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
