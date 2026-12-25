import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { MobileListGate } from '@/components/ui/see-more-button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LoadingState } from '@/components/ui/loading-state'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/auth-hooks'
import {
  useArchiveProject,
  useAssignWorker,
  useHardDeleteProject,
  useProfiles,
  useProject,
  useProjectAssignments,
  useProjectDocuments,
  useProjectWarrantyAudit,
  useRemoveAssignment,
  useRestoreProject,
  useUpdateProject,
} from '@/features/data/hooks'
import { ProjectUpdates } from '@/features/projects/project-updates'
import { ProjectLocationPanel } from '@/features/projects/project-location-panel'
import { ProjectFinancePanel } from '@/features/projects/project-finance'
import {
  canAddProjectReceipt,
  canManageAllProjectReceipts,
  canManageContractFinance,
  canViewContractFinance,
  canViewProjectReceipts,
} from '@/lib/project-finance'
import {
  formatDate,
  formatRelative,
  fullName,
  isManagementRole,
  projectStatusLabel,
  roleLabel,
  warrantyStatusLabel,
} from '@/lib/utils'
import { confirmAction } from '@/lib/uploads'
import { scheduleScrollToId } from '@/lib/focus-scroll'
import { ProjectFilesList } from '@/features/projects/project-files-list'
import { ProjectCoverPhoto } from '@/features/projects/project-cover-photo'
import { canManageProjectCover } from '@/lib/document-visibility'
import { projectSchema, type ProjectFormValues } from '@/lib/validations'
import type { ProjectStatus } from '@/types/database'
import { ProjectContentUploadDialog } from '@/features/projects/project-content-upload'
import { ProjectClientsSection } from '@/features/projects/project-clients-section'
import { ProjectContactSection } from '@/features/projects/project-contact-section'
import { FindNearbyLink } from '@/features/nearby/find-nearby-link'
import { splitWorkerAssignments } from '@/features/projects/project-people'
import { useSubcontractorReadiness } from '@/features/subcontractors/hooks'
import {
  ManagementCloseoutStatusCard,
} from '@/features/closeout/management-closeout-panel'
import { PreviousWorkdayUpdate } from '@/features/closeout/previous-workday-update'
import { ProjectCloseoutForm } from '@/features/closeout/closeout-form'
import { ProjectWorkOrdersSection } from '@/features/work-orders/project-work-orders-section'
import { ProjectMaterialFinishesSection } from '@/features/projects/material-finishes-section'
import { useMyDailyCloseoutsToday } from '@/features/data/hooks'
import { isCloseoutSatisfied } from '@/lib/daily-project-closeout'

export function ProjectDetailPage() {
  const { projectId } = useParams()
  const [params] = useSearchParams()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const { data: project, isLoading, isError } = useProject(projectId)
  const {
    data: assignments = [],
    isLoading: assignmentsLoading,
    isError: assignmentsError,
  } = useProjectAssignments(projectId)
  const { data: documents = [] } = useProjectDocuments(projectId)
  const { data: warrantyAudit = [] } = useProjectWarrantyAudit(projectId)
  const { data: workers = [] } = useProfiles({ role: ['employee', 'subcontractor', 'project_manager'] })
  const { data: clients = [] } = useProfiles({ role: 'client' })
  const { data: myCloseouts = [] } = useMyDailyCloseoutsToday()
  const updateProject = useUpdateProject(projectId ?? '')
  const archiveProject = useArchiveProject()
  const restoreProject = useRestoreProject()
  const hardDeleteProject = useHardDeleteProject()
  const assignWorker = useAssignWorker()
  const removeAssignment = useRemoveAssignment()
  const [selectedWorker, setSelectedWorker] = useState('')
  const [showAllPeople, setShowAllPeople] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)
  const focusDocId = params.get('doc')
  const focusTab = params.get('tab')

  useEffect(
    () => scheduleScrollToId(focusDocId ? `doc-${focusDocId}` : focusTab === 'files' ? 'project-files' : null),
    [focusTab, focusDocId, documents],
  )

  const editForm = useForm<ProjectFormValues>({
    resolver: zodResolver(projectSchema),
    values: project
      ? {
          name: project.name,
          description: project.description ?? '',
          location: project.location ?? '',
          status: project.status,
          priority: project.priority,
          start_date: project.start_date ?? '',
          deadline: project.deadline ?? '',
          warranty_ends_on: project.warranty_ends_on ?? '',
        }
      : undefined,
  })

  const assignedIds = useMemo(
    () => new Set(assignments.map((item) => item.profile_id)),
    [assignments],
  )

  const availableWorkers = useMemo(() => {
    return workers.filter(
      (worker) =>
        worker.approval_status === 'approved' &&
        worker.is_active &&
        !worker.archived_at &&
        !assignedIds.has(worker.id),
    )
  }, [workers, assignedIds])

  const subcontractorIds = useMemo(
    () => availableWorkers.filter((worker) => worker.role === 'subcontractor').map((worker) => worker.id),
    [availableWorkers],
  )
  const { data: subcontractorReadiness } = useSubcontractorReadiness(subcontractorIds)
  const notReadyInfo = (id: string) => {
    const row = subcontractorReadiness?.get(id)
    return row && row.status !== 'ready' ? row : null
  }
  const notReady = (id: string) => Boolean(notReadyInfo(id))
  const selectedNotReady = selectedWorker ? notReadyInfo(selectedWorker) : null

  const clientOptions = useMemo(
    () =>
      clients.filter(
        (client) => client.approval_status === 'approved' && client.is_active && !client.archived_at,
      ),
    [clients],
  )

  const workerAssignments = useMemo(
    () => assignments.filter((item) => item.profile?.role !== 'client'),
    [assignments],
  )
  const { managers: managerAssignments, others: otherWorkerAssignments } = useMemo(
    () => splitWorkerAssignments(workerAssignments),
    [workerAssignments],
  )
  const visibleWorkerAssignments = showAllPeople
    ? [...managerAssignments, ...otherWorkerAssignments]
    : managerAssignments
  const clientAssignments = useMemo(
    () => assignments.filter((item) => item.profile?.role === 'client'),
    [assignments],
  )

  if (isLoading) return <LoadingState />
  if (isError || !project) {
    return <EmptyState title="Project not found" description="It may have been archived or you lack access." />
  }

  const canManage = isManagementRole(profile?.role)
  // Employees who can open this project are assigned (projects RLS). Prefer list match when present.
  const isAssignedToProject = Boolean(
    (profile?.id && assignedIds.has(profile.id)) || profile?.role === 'employee',
  )
  const showContractFinance = canViewContractFinance(profile?.role)
  const showReceipts = canViewProjectReceipts(profile?.role, isAssignedToProject)

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2 px-2">
            <Link to="/projects">← Back to projects</Link>
          </Button>
          <h1 className="font-display text-3xl font-semibold">{project.name}</h1>
          <p className="text-muted-foreground">{project.location || 'Location not set'}</p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex flex-wrap items-center gap-2">
            {project.archived_at ? <Badge variant="secondary">Archived</Badge> : null}
            <Badge>{projectStatusLabel(project.status)}</Badge>
            <Badge variant="secondary">{project.priority}</Badge>
          </div>
          <FindNearbyLink project={project} role={profile?.role} />
          {canManage && !project.archived_at ? (
            <Button
              size="sm"
              variant="outline"
              className="min-h-11 w-full sm:w-auto"
              onClick={async () => {
                if (
                  !confirmAction(
                    `Archive project "${project.name}"? This record will be moved to Recovery Center and can be restored by authorized management. It stays available for warranty lookup.`,
                  )
                ) {
                  return
                }
                try {
                  await archiveProject.mutateAsync(project.id)
                  toast.success('Project archived')
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Archive failed')
                }
              }}
            >
              Archive
            </Button>
          ) : null}
          {canManage && project.archived_at ? (
            <Button
              size="sm"
              variant="outline"
              className="min-h-11 w-full sm:w-auto"
              onClick={async () => {
                try {
                  await restoreProject.mutateAsync(project.id)
                  toast.success('Project restored')
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Restore failed')
                }
              }}
            >
              Restore
            </Button>
          ) : null}
          {canManage ? (
            <Button
              size="sm"
              variant="destructive"
              className="min-h-11 w-full sm:w-auto"
              disabled={hardDeleteProject.isPending}
              onClick={async () => {
                if (
                  !confirmAction(
                    `PERMANENTLY delete "${project.name}"? This action cannot be undone. Projects with payments, receipts, saved files, or other protected history must be archived to Recovery Center instead.`,
                  )
                ) {
                  return
                }
                if (
                  !confirmAction(`Really delete "${project.name}" forever?`)
                ) {
                  return
                }
                try {
                  await hardDeleteProject.mutateAsync(project.id)
                  toast.success('Project permanently deleted')
                  navigate('/projects')
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Delete failed')
                }
              }}
            >
              Delete forever
            </Button>
          ) : null}
          {canManage ? (
            <Dialog open={editOpen} onOpenChange={setEditOpen}>
              <DialogTrigger asChild>
                <Button size="sm" variant="outline" className="min-h-11 w-full sm:w-auto">
                  Edit project
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Edit project</DialogTitle>
                </DialogHeader>
                <form
                  className="space-y-3"
                  onSubmit={editForm.handleSubmit(async (values) => {
                    try {
                      await updateProject.mutateAsync(values)
                      toast.success('Project updated')
                      setEditOpen(false)
                    } catch (error) {
                      toast.error(error instanceof Error ? error.message : 'Update failed')
                    }
                  })}
                >
                  <div className="space-y-1">
                    <Label>Name</Label>
                    <Input {...editForm.register('name')} />
                  </div>
                  <div className="space-y-1">
                    <Label>Location</Label>
                    <Input {...editForm.register('location')} />
                  </div>
                  <div className="space-y-1">
                    <Label>Description</Label>
                    <Textarea {...editForm.register('description')} />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label>Status</Label>
                      <Select
                        value={editForm.watch('status')}
                        onValueChange={(value) => editForm.setValue('status', value as ProjectFormValues['status'])}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="not_started">Not Started</SelectItem>
                          <SelectItem value="in_progress">In Progress</SelectItem>
                          <SelectItem value="waiting">Waiting</SelectItem>
                          <SelectItem value="completed">Completed</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>Priority</Label>
                      <Select
                        value={editForm.watch('priority')}
                        onValueChange={(value) => editForm.setValue('priority', value as ProjectFormValues['priority'])}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="low">Low</SelectItem>
                          <SelectItem value="medium">Medium</SelectItem>
                          <SelectItem value="high">High</SelectItem>
                          <SelectItem value="urgent">Urgent</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label>Start date</Label>
                      <Input type="date" {...editForm.register('start_date')} />
                    </div>
                    <div className="space-y-1">
                      <Label>Deadline</Label>
                      <Input type="date" {...editForm.register('deadline')} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label>Warranty ends</Label>
                    <Input type="date" {...editForm.register('warranty_ends_on')} />
                    <p className="text-xs text-muted-foreground">
                      Defaults to completion + 7 years. Once set, the date can be changed but not
                      cleared. Hard delete is blocked while warranty is active.
                    </p>
                  </div>
                  <Button type="submit" disabled={updateProject.isPending}>
                    Save changes
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Project information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>{project.description || 'No description provided.'}</p>
              <p>Start: {formatDate(project.start_date)}</p>
              <p>Deadline: {formatDate(project.deadline)}</p>
              <p>Warranty ends: {formatDate(project.warranty_ends_on)}</p>
              <p className="text-muted-foreground">{warrantyStatusLabel(project.warranty_ends_on)}</p>
              {project.archived_at ? (
                <p className="text-muted-foreground">Archived {formatDate(project.archived_at)}</p>
              ) : null}
              <div className="space-y-2 pt-2">
                <Label>Update status</Label>
                <Select
                  value={project.status}
                  disabled={!canManage}
                  onValueChange={async (value) => {
                    try {
                      await updateProject.mutateAsync({ status: value as ProjectStatus })
                      toast.success('Status updated')
                    } catch (error) {
                      toast.error(error instanceof Error ? error.message : 'Update failed')
                    }
                  }}
                >
                  <SelectTrigger className="max-w-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="not_started">Not Started</SelectItem>
                    <SelectItem value="in_progress">In Progress</SelectItem>
                    <SelectItem value="waiting">Waiting</SelectItem>
                    <SelectItem value="completed">Completed</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          {showContractFinance ? (
            <ProjectFinancePanel
              project={project}
              showContractFinance
              showReceipts={false}
              canManageContract={canManageContractFinance(profile?.role)}
              canAddReceipt={false}
              canManageReceipts={false}
              currentUserId={profile?.id}
            />
          ) : null}

          <ProjectUpdates projectId={project.id} />

          <ProjectMaterialFinishesSection
            projectId={project.id}
            viewerRole={profile?.role}
            canEdit={Boolean(
              canManage ||
                (isAssignedToProject &&
                  (profile?.role === 'employee' || profile?.role === 'project_manager')),
            )}
          />

          {showReceipts ? (
            <ProjectFinancePanel
              project={project}
              showContractFinance={false}
              showReceipts
              canManageContract={false}
              canAddReceipt={canAddProjectReceipt(profile?.role, isAssignedToProject)}
              canManageReceipts={canManageAllProjectReceipts(profile?.role)}
              currentUserId={profile?.id}
            />
          ) : null}

          {canManage ? <ProjectLocationPanel project={project} /> : null}

          <Card id="project-files">
            <CardHeader className="pb-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <CardTitle>Photos & documents</CardTitle>
                  <p className="text-sm text-muted-foreground">
                    Photos are site images. Documents are formal project files. Expense receipts
                    belong in Your receipts / Project receipts above.
                  </p>
                  {canManage ? (
                    <p className="mt-1 text-sm text-muted-foreground">
                      Photos are shared with the assigned team. Documents stay with management and
                      the client unless you turn on Visible to Project Team.
                    </p>
                  ) : null}
                </div>
                <Button
                  size="sm"
                  disabled={!profile?.organization_id}
                  onClick={() => setUploadOpen(true)}
                >
                  + Upload
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {canManageProjectCover(profile) ? <ProjectCoverPhoto project={project} documents={documents} /> : null}
              <ProjectFilesList documents={documents} viewer={profile} focusDocId={focusDocId} />
            </CardContent>
          </Card>

          <ProjectContentUploadDialog
            projectId={project.id}
            open={uploadOpen}
            onOpenChange={setUploadOpen}
          />
        </div>

        <div className="space-y-6">
          {canManage ? <ProjectWorkOrdersSection projectId={project.id} /> : null}
          {canManage ? (
            <ManagementCloseoutStatusCard projectId={project.id} assignments={workerAssignments} />
          ) : null}
          {myCloseouts.some(
            (row) => row.project_id === project.id && !isCloseoutSatisfied(row),
          ) ? (
            <ProjectCloseoutForm projectId={project.id} projectName={project.name} />
          ) : null}
          <PreviousWorkdayUpdate projectId={project.id} />
          <Card>
            <CardHeader>
              <CardTitle>People on this project</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-3">
                <div>
                  <p className="text-sm font-medium">Assign to worker</p>
                  <p className="text-xs text-muted-foreground">
                    Employees, subcontractors, and project managers.
                  </p>
                </div>
                {canManage ? (
                  <div className="space-y-2">
                    <Select value={selectedWorker} onValueChange={setSelectedWorker}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select a worker" />
                      </SelectTrigger>
                      <SelectContent>
                        {availableWorkers.length === 0 ? (
                          <SelectItem value="none" disabled>
                            No available workers
                          </SelectItem>
                        ) : (
                          availableWorkers.map((worker) => (
                            <SelectItem key={worker.id} value={worker.id}>
                              {fullName(worker.first_name, worker.last_name)} ({roleLabel(worker.role)})
                              {notReady(worker.id) ? ' — NOT READY TO WORK' : ''}
                            </SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                    {selectedNotReady ? (
                      <div className="rounded-md border border-destructive/50 bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert">
                        <p className="font-semibold">NOT READY TO WORK</p>
                        <p>
                          {[...selectedNotReady.attention_labels, ...selectedNotReady.missing_labels, ...selectedNotReady.pending_labels].join(', ') ||
                            'Documents are not approved yet.'}
                        </p>
                      </div>
                    ) : null}
                    <Button
                      size="sm"
                      className="w-full"
                      variant={selectedNotReady ? 'destructive' : 'default'}
                      disabled={!selectedWorker || selectedWorker === 'none'}
                      onClick={async () => {
                        if (
                          selectedNotReady &&
                          !confirmAction('This subcontractor is NOT READY TO WORK. Assign anyway?')
                        ) {
                          return
                        }
                        try {
                          await assignWorker.mutateAsync({
                            projectId: project.id,
                            profileId: selectedWorker,
                          })
                          setSelectedWorker('')
                          toast.success('Worker assigned')
                        } catch (error) {
                          toast.error(error instanceof Error ? error.message : 'Assignment failed')
                        }
                      }}
                    >
                      {selectedNotReady ? 'Assign anyway' : 'Assign worker'}
                    </Button>
                  </div>
                ) : null}
                {workerAssignments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No workers assigned yet.</p>
                ) : (
                  <MobileListGate>
                    {visibleWorkerAssignments.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No project manager assigned.</p>
                    ) : (
                      visibleWorkerAssignments.map((assignment) => (
                        <div
                          key={assignment.id}
                          className="flex flex-col gap-2 rounded-md border border-border px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div>
                            <p className="font-medium">
                              {assignment.profile
                                ? fullName(assignment.profile.first_name, assignment.profile.last_name)
                                : 'Worker'}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {assignment.profile ? roleLabel(assignment.profile.role) : '—'} · assigned{' '}
                              {formatRelative(assignment.assigned_at)}
                            </p>
                          </div>
                          {canManage ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="min-h-11 w-full sm:w-auto"
                              onClick={async () => {
                                try {
                                  await removeAssignment.mutateAsync({
                                    assignmentId: assignment.id,
                                    projectId: project.id,
                                    profileId: assignment.profile_id,
                                  })
                                  toast.success('Worker removed')
                                } catch (error) {
                                  toast.error(error instanceof Error ? error.message : 'Remove failed')
                                }
                              }}
                            >
                              Remove
                            </Button>
                          ) : null}
                        </div>
                      ))
                    )}
                    {otherWorkerAssignments.length > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2 hidden w-full lg:inline-flex"
                        aria-expanded={showAllPeople}
                        onClick={() => setShowAllPeople((open) => !open)}
                      >
                        {showAllPeople ? 'See less' : 'See more'}
                      </Button>
                    ) : null}
                  </MobileListGate>
                )}
              </div>

              {canManage ? (
                <div className="border-t border-border pt-6">
                  <ProjectClientsSection
                    projectId={project.id}
                    clientAssignments={clientAssignments}
                    clientOptions={clientOptions}
                    canManage={canManage}
                    assignmentsLoading={assignmentsLoading}
                    assignmentsError={assignmentsError}
                  />
                </div>
              ) : profile?.role === 'employee' ? (
                <div className="border-t border-border pt-6">
                  <ProjectContactSection projectId={project.id} />
                </div>
              ) : null}
            </CardContent>
          </Card>

          {canManage ? (
            <Card>
              <CardHeader>
                <CardTitle>Warranty & archive audit</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {warrantyAudit.length === 0 ? (
                  <EmptyState title="No warranty or archive changes logged yet" />
                ) : (
                  warrantyAudit.map((item) => {
                    const actionLabel =
                      item.action === 'project_archived'
                        ? 'Archived'
                        : item.action === 'project_restored'
                          ? 'Restored'
                          : item.action === 'warranty_date_changed'
                            ? 'Warranty date changed'
                            : item.action
                    return (
                      <div key={item.id} className="rounded-md border border-border px-3 py-2 text-sm">
                        <p className="font-medium">{actionLabel}</p>
                        <p className="text-xs text-muted-foreground">
                          {item.actor
                            ? fullName(item.actor.first_name, item.actor.last_name)
                            : 'System'}{' '}
                          · {formatRelative(item.created_at)}
                        </p>
                        {item.action === 'warranty_date_changed' ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {formatDate(String(item.metadata?.previous_warranty_ends_on ?? ''))} →{' '}
                            {formatDate(String(item.metadata?.warranty_ends_on ?? ''))}
                          </p>
                        ) : null}
                      </div>
                    )
                  })
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  )
}
