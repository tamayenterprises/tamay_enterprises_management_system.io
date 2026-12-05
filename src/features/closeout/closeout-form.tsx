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
  buildCloseoutUpdateContent,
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
      toast.error('Complete the required closeout fields before saving')
      return
    }
    try {
      let noteId: string | null = null
      const photo = photoFiles[0] ?? null
      if (photo || form.workCompleted.trim()) {
        const note = await createUpdate.mutateAsync({
          projectId,
          content: buildCloseoutUpdateContent(form),
          photo,
          visibleToClient: false,
        })
        noteId = note.id
      }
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
        projectNoteId: noteId,
      })
      setPhotoFiles([])
      toast.success('Project closeout complete')
      onCompleted?.()
      onOpenChange?.(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save closeout')
    }
  }

  const body = (
    <div className="space-y-4">
      {projectName ? <p className="text-sm font-medium text-primary">{projectName}</p> : null}
      {satisfied ? (
        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
          ✓ PROJECT CLOSEOUT COMPLETE
          {closeout?.override_at && !closeout.completed_at
            ? ` (management override: ${closeout.override_reason ?? 'approved'})`
            : null}
        </p>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor={`closeout-work-${projectId}`}>1. Work completed today</Label>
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
        <Label htmlFor={`closeout-next-${projectId}`}>2. Next workday plan</Label>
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
        <Label htmlFor={`closeout-materials-${projectId}`}>3. Materials needed</Label>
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
        <Label htmlFor={`closeout-tools-${projectId}`}>4. Tools needed</Label>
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
          placeholder="Finish nailer"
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
        <Label htmlFor={`closeout-issues-${projectId}`}>5. Issues / important notes</Label>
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
          placeholder="Optional"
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
          No issues to report
        </label>
      </div>

      <div className="space-y-1.5">
        <Label>6. Photos (optional — uses Project Updates)</Label>
        <FilePickerButton
          accept={resolvedImageUploadAccept()}
          multiple={false}
          disabled={satisfied || busy}
          onFiles={(files) => setPhotoFiles(files.slice(0, 1))}
          label="Add photo"
        />
        <SelectedFilesList files={photoFiles} onChange={setPhotoFiles} />
        <p className="text-xs text-muted-foreground">
          Photos are stored with the existing Project Updates system.
        </p>
      </div>

      {!satisfied ? (
        <Button className="min-h-11 w-full" disabled={busy} onClick={() => void submit()}>
          {busy ? 'Saving…' : 'Save Project Closeout'}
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
            <DialogTitle>Today&apos;s Project Closeout</DialogTitle>
          </DialogHeader>
          {body}
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Today&apos;s Project Closeout</CardTitle>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  )
}
