import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { usePreviousDailyCloseout } from '@/features/data/hooks'
import { formatMaterialsList, formatToolsList } from '@/lib/daily-project-closeout'
import { formatDate } from '@/lib/utils'

export function PreviousWorkdayUpdate({ projectId }: { projectId: string }) {
  const { data: previous, isLoading } = usePreviousDailyCloseout(projectId)

  if (isLoading || !previous) return null

  const materials = formatMaterialsList(previous)
  const tools = formatToolsList(previous)
  const issuesText =
    previous.no_issues || !previous.issues_notes?.trim()
      ? 'No internal issues to report.'
      : previous.issues_notes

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
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Materials Needed
          </p>
          {materials.length > 0 ? (
            <ul className="list-disc space-y-0.5 pl-5">
              {materials.map((item) => (
                <li key={`m-${item}`}>{item}</li>
              ))}
            </ul>
          ) : (
            <p>No materials needed.</p>
          )}
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Tools Needed
          </p>
          {tools.length > 0 ? (
            <ul className="list-disc space-y-0.5 pl-5">
              {tools.map((item) => (
                <li key={`t-${item}`}>{item}</li>
              ))}
            </ul>
          ) : (
            <p>No additional tools needed.</p>
          )}
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Internal Notes
          </p>
          <p className="whitespace-pre-wrap">{issuesText}</p>
        </div>
      </CardContent>
    </Card>
  )
}
