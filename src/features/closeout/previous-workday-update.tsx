import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { usePreviousDailyCloseout } from '@/features/data/hooks'
import { formatMaterialsList, formatToolsList } from '@/lib/daily-project-closeout'
import { formatDate } from '@/lib/utils'

export function PreviousWorkdayUpdate({ projectId }: { projectId: string }) {
  const { data: previous, isLoading } = usePreviousDailyCloseout(projectId)

  if (isLoading || !previous) return null

  const materials = formatMaterialsList(previous)
  const tools = formatToolsList(previous)

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Previous workday closeout</CardTitle>
        <p className="text-xs text-muted-foreground">
          {formatDate(
            previous.work_date.includes('T')
              ? previous.work_date
              : `${previous.work_date}T12:00:00`,
          )}{' '}
          · Staff only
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
        {materials.length > 0 ? (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Materials</p>
            <ul className="list-disc space-y-0.5 pl-5">
              {materials.map((item) => (
                <li key={`m-${item}`}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {tools.length > 0 ? (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Tools</p>
            <ul className="list-disc space-y-0.5 pl-5">
              {tools.map((item) => (
                <li key={`t-${item}`}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {previous.issues_notes && !previous.no_issues ? (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Internal notes
            </p>
            <p className="whitespace-pre-wrap">{previous.issues_notes}</p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
