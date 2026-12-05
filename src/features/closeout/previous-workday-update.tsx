import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { usePreviousDailyCloseout } from '@/features/data/hooks'
import { formatBringList } from '@/lib/daily-project-closeout'
import { formatDate } from '@/lib/utils'

export function PreviousWorkdayUpdate({ projectId }: { projectId: string }) {
  const { data: previous, isLoading } = usePreviousDailyCloseout(projectId)

  if (isLoading || !previous) return null

  const bring = formatBringList(previous)

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Previous workday update</CardTitle>
        <p className="text-xs text-muted-foreground">
          {formatDate(
            previous.work_date.includes('T')
              ? previous.work_date
              : `${previous.work_date}T12:00:00`,
          )}
        </p>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Completed</p>
          <p className="whitespace-pre-wrap">{previous.work_completed}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Next</p>
          <p className="whitespace-pre-wrap">{previous.next_workday_plan}</p>
        </div>
        {bring.length > 0 ? (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Bring</p>
            <ul className="list-disc space-y-0.5 pl-5">
              {bring.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {previous.issues_notes && !previous.no_issues ? (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Notes</p>
            <p className="whitespace-pre-wrap">{previous.issues_notes}</p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
