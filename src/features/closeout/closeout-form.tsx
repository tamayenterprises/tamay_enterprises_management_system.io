import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FilePickerButton, SelectedFilesList } from '@/components/ui/file-picker-button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  useCompleteDailyProjectCloseout,
  useCreateProjectUpdate,
  useProjectDailyCloseout,
} from '@/features/data/hooks'
import {
  buildDailyProjectUpdateContent,
  isCloseoutFormComplete,
  isCloseoutSatisfied,
  validateCloseoutForm,
  type CloseoutFormInput,
} from '@/lib/daily-project-closeout'
import { resolvedImageUploadAccept } from '@/lib/uploads'
import type { DailyProjectCloseout } from '@/types/database'

function emptyForm(row?: DailyProjectCloseout | null): CloseoutFormInput {
  return {
    workCompleted: row?.work_completed ?? '',
    nextWorkdayPlan: row?.next_workday_plan ?? '',
    materialsNeeded: row?.materials_needed ?? '',
    noMaterialsNeeded: Boolean(row?.no_materials_needed),
    toolsNeeded: row?.tools_needed ?? '',
    noToolsNeeded: Boolean(row?.no_tools_needed),
    issuesNotes: row?.issues_notes ?? '',
    noIssues: Boolean(row?.no_issues),
    visibleToClient: true,
    requiresAttention: false,
  }
}

export function ProjectCloseoutForm({
  projectId,
  projectName,
  open,
  onOpenChange,
  onCompleted,
}: {
  projectId: string
  projectName?: string | null
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onCompleted?: () => void
}) {
  const { data: closeout } = useProjectDailyCloseout(projectId)
  const complete = useCompleteDailyProjectCloseout()
  const createUpdate = useCreateProjectUpdate()
  const [form, setForm] = useState<CloseoutFormInput>(() => emptyForm(null))
  const [photoFiles, setPhotoFiles] = useState<File[]>([])

  useEffect(() => {
    setForm(emptyForm(closeout))
  }, [closeout])

  const satisfied = isCloseoutSatisfied(closeout)
  const errors = useMemo(() => validateCloseoutForm(form), [form])
  const busy = complete.isPending || createUpdate.isPending

  async function submit() {
    if (!isCloseoutFormComplete(form)) {
      toast.error('Complete Daily Project Update and Next Workday Prep before saving')
      return
    }
    try {
      const photo = photoFiles[0] ?? null
      const note = await createUpdate.mutateAsync({
        projectId,
        content: buildDailyProjectUpdateContent(form),
        photo,
        visibleToClient: form.visibleToClient,
        requiresAttention: form.requiresAttention,
      })
      await complete.mutateAsync({
        projectId,
        workCompleted: form.workCompleted,
        nextWorkdayPlan: form.nextWorkdayPlan,
        materialsNeeded: form.noMaterialsNeeded ? null : form.materialsNeeded,
        noMaterialsNeeded: form.noMaterialsNeeded,
        toolsNeeded: form.noToolsNeeded ? null : form.toolsNeeded,
        noToolsNeeded: form.noToolsNeeded,
        issuesNotes: form.noIssues ? null : form.issuesNotes,
        noIssues: form.noIssues,
        projectNoteId: note.id,
      })
      setPhotoFiles([])
      toast.success('Daily Project Closeout complete')
      onCompleted?.()
      onOpenChange?.(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save closeout')
    }
  }

  const body = (
    <div className="space-y-5">
      {projectName ? <p className="text-sm font-medium text-primary">{projectName}</p> : null}
      {satisfied ? (
        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
          ✓ Daily Project Closeout complete
          {closeout?.override_at && !closeout.completed_at
            ? ` (management override: ${closeout.override_reason ?? 'approved'})`
            : null}
        </p>
      ) : null}

      <section className="space-y-3 rounded-lg border border-border p-3">
        <div>
          <h3 className="text-sm font-semibold tracking-wide text-primary">A. Daily Project Update</h3>
          <p className="text-xs text-muted-foreground">
            Saved as a normal Project Update. Client sees it only when Visible to Client is on.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`closeout-work-${projectId}`}>What was completed today</Label>
          <Textarea
            id={`closeout-work-${projectId}`}
            value={form.workCompleted}
            disabled={satisfied}
            onChange={(event) => setForm((prev) => ({ ...prev, workCompleted: event.target.value }))}
            placeholder="Installed base cabinets and leveled the island."
            rows={3}
          />
          {errors.includes('work_completed') ? (
            <p className="text-xs text-destructive">Required</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`closeout-next-${projectId}`}>What is planned next</Label>
          <Textarea
            id={`closeout-next-${projectId}`}
            value={form.nextWorkdayPlan}
            disabled={satisfied}
            onChange={(event) => setForm((prev) => ({ ...prev, nextWorkdayPlan: event.target.value }))}
            placeholder="Install wall cabinets and crown molding."
            rows={3}
          />
          {errors.includes('next_workday_plan') ? (
            <p className="text-xs text-destructive">Required</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label>Photos (optional)</Label>
          <FilePickerButton
            accept={resolvedImageUploadAccept()}
            multiple={false}
            disabled={satisfied || busy}
            onFiles={(files) => setPhotoFiles(files.slice(0, 1))}
            label="Add photo"
          />
          <SelectedFilesList files={photoFiles} onChange={setPhotoFiles} />
          <p className="text-xs text-muted-foreground">Uses the existing Project Updates photo storage.</p>
        </div>

        <div className="space-y-1">
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5 accent-primary"
              checked={form.visibleToClient}
              disabled={satisfied}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, visibleToClient: event.target.checked }))
              }
            />
            Visible to Client
          </label>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5 accent-primary"
              checked={form.requiresAttention}
              disabled={satisfied}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, requiresAttention: event.target.checked }))
              }
            />
            Requires Attention
          </label>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border border-border bg-[#fbfcff] p-3">
        <div>
          <h3 className="text-sm font-semibold tracking-wide text-primary">B. Next Workday Prep</h3>
          <p className="text-xs text-muted-foreground">
            Internal only — never shown in Client Portal.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`closeout-materials-${projectId}`}>Materials needed</Label>
          <Textarea
            id={`closeout-materials-${projectId}`}
            value={form.materialsNeeded}
            disabled={satisfied || form.noMaterialsNeeded}
            onChange={(event) =>
              setForm((prev) => ({
                ...prev,
                materialsNeeded: event.target.value,
                noMaterialsNeeded: false,
              }))
            }
            placeholder={'3" cabinet screws, white silicone'}
            rows={2}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 accent-primary"
              checked={form.noMaterialsNeeded}
              disabled={satisfied}
              onChange={(event) =>
                setForm((prev) => ({
                  ...prev,
                  noMaterialsNeeded: event.target.checked,
                  materialsNeeded: event.target.checked ? '' : prev.materialsNeeded,
                }))
              }
            />
            No materials needed
          </label>
          {errors.includes('materials') ? (
            <p className="text-xs text-destructive">Enter materials or check none needed</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`closeout-tools-${projectId}`}>Tools needed</Label>
          <Textarea
            id={`closeout-tools-${projectId}`}
            value={form.toolsNeeded}
            disabled={satisfied || form.noToolsNeeded}
            onChange={(event) =>
              setForm((prev) => ({
                ...prev,
                toolsNeeded: event.target.value,
                noToolsNeeded: false,
              }))
            }
            placeholder="Finish nailer, laser"
            rows={2}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 accent-primary"
              checked={form.noToolsNeeded}
              disabled={satisfied}
              onChange={(event) =>
                setForm((prev) => ({
                  ...prev,
                  noToolsNeeded: event.target.checked,
                  toolsNeeded: event.target.checked ? '' : prev.toolsNeeded,
                }))
              }
            />
            No additional tools needed
          </label>
          {errors.includes('tools') ? (
            <p className="text-xs text-destructive">Enter tools or check none needed</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`closeout-issues-${projectId}`}>Internal notes / issues</Label>
          <Textarea
            id={`closeout-issues-${projectId}`}
            value={form.issuesNotes}
            disabled={satisfied || form.noIssues}
            onChange={(event) =>
              setForm((prev) => ({
                ...prev,
                issuesNotes: event.target.value,
                noIssues: false,
              }))
            }
            placeholder="Optional — staff only"
            rows={2}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 accent-primary"
              checked={form.noIssues}
              disabled={satisfied}
              onChange={(event) =>
                setForm((prev) => ({
                  ...prev,
                  noIssues: event.target.checked,
                  issuesNotes: event.target.checked ? '' : prev.issuesNotes,
                }))
              }
            />
            No internal issues to report
          </label>
        </div>
      </section>

      {!satisfied ? (
        <Button className="min-h-11 w-full" disabled={busy} onClick={() => void submit()}>
          {busy ? 'Saving…' : 'Save Daily Project Closeout'}
        </Button>
      ) : (
        <Button asChild variant="outline" className="min-h-11 w-full">
          <Link to={`/projects/${projectId}`}>Open project</Link>
        </Button>
      )}
    </div>
  )

  if (open != null && onOpenChange) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Daily Project Closeout</DialogTitle>
          </DialogHeader>
          {body}
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Daily Project Closeout</CardTitle>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  )
}
