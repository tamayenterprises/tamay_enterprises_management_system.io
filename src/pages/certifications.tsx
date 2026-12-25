import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { SeeMoreButton } from '@/components/ui/see-more-button'
import { FilePickerButton } from '@/components/ui/file-picker-button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LoadingState } from '@/components/ui/loading-state'
import { NativeSelect } from '@/components/ui/native-select'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/auth-hooks'
import {
  createCertificationProofUrl,
  useCertifications,
  useCreateCertification,
  useDeleteCertification,
  usePendingDocumentDeleteRequests,
  useProfiles,
  useRequestCertificationDelete,
  useReviewDocumentDelete,
  useUpdateCertification,
} from '@/features/data/hooks'
import { DeleteRequestDialog } from '@/features/documents/delete-request-dialog'
import { DocumentsLibrary } from '@/features/documents/documents-library'
import {
  CERTIFICATION_TYPES,
  canRequestCertificationDelete,
  certificationMatchesType,
  isSelfUploadedCertification,
} from '@/lib/certification-source'
import { scheduleScrollToId } from '@/lib/focus-scroll'
import { useListPreview } from '@/lib/list-preview'
import { canAccessAdmin, certificationStatusLabel, formatDate, fullName } from '@/lib/utils'
import { resolvedDocumentUploadAccept, confirmAction } from '@/lib/uploads'
import { certificationSchema, type CertificationFormValues } from '@/lib/validations'
import type { Certification, CertificationStatus } from '@/types/database'

const CERTIFICATIONS_PREVIEW = 2
const CERTIFICATIONS_STEP = 3

export function CertificationsPage() {
  const { profile } = useAuth()
  const [params] = useSearchParams()
  const focusCertId = params.get('cert')
  const canManage = profile?.role === 'admin'
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'all' | CertificationStatus>('all')
  const [type, setType] = useState<string>('all')
  const [createOpen, setCreateOpen] = useState(false)
  const [proofFile, setProofFile] = useState<File | null>(null)

  const { data, isLoading } = useCertifications({
    search,
    status: status === 'all' ? undefined : status,
    profileId: canManage ? undefined : profile?.id,
  })
  const { data: profiles = [] } = useProfiles({
    role: ['employee', 'subcontractor', 'project_manager'],
  })
  const createCertification = useCreateCertification()
  const updateCertification = useUpdateCertification()
  const deleteCertification = useDeleteCertification()

  const form = useForm<CertificationFormValues>({
    resolver: zodResolver(certificationSchema),
    defaultValues: {
      name: '',
      certification_type: 'OSHA',
      profile_id: profile?.id ?? '',
      issue_date: '',
      expiration_date: '',
      notes: '',
    },
  })

  const workers = useMemo(
    () => profiles.filter((person) => person.approval_status === 'approved' && person.is_active && !person.archived_at),
    [profiles],
  )

  const showAllTypes = type === 'all'
  const certifications = useMemo(
    () => (data ?? []).filter((cert) => certificationMatchesType(cert, type)),
    [data, type],
  )
  const companyCerts = useMemo(
    () =>
      canManage
        ? []
        : certifications.filter((cert) => !isSelfUploadedCertification(cert, profile?.id)),
    [canManage, certifications, profile?.id],
  )
  const ownCerts = useMemo(
    () =>
      canManage
        ? []
        : certifications.filter((cert) => isSelfUploadedCertification(cert, profile?.id)),
    [canManage, certifications, profile?.id],
  )
  const list = useListPreview(
    certifications,
    `${search}:${status}:${type}`,
    CERTIFICATIONS_STEP,
    CERTIFICATIONS_PREVIEW,
  )
  const companyList = useListPreview(
    companyCerts,
    `company:${search}:${status}:${type}`,
    CERTIFICATIONS_STEP,
    CERTIFICATIONS_PREVIEW,
  )
  const ownList = useListPreview(
    ownCerts,
    `own:${search}:${status}:${type}`,
    CERTIFICATIONS_STEP,
    CERTIFICATIONS_PREVIEW,
  )
  const alertCounts = useMemo(() => {
    return {
      expiring: certifications.filter((c) => c.status === 'expiring_soon').length,
      expired: certifications.filter((c) => c.status === 'expired').length,
      missing: certifications.filter((c) => c.status === 'missing').length,
      valid: certifications.filter((c) => c.status === 'valid').length,
    }
  }, [certifications])

  if (isLoading && !data) return <LoadingState />

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold">Certifications</h1>
          <p className="text-sm text-muted-foreground">
            {canManage
              ? 'Track OSHA, CPR, equipment, and trade credentials across the workforce.'
              : 'Company-uploaded credentials stay separate from certifications you add. Personal documents live on this page too.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input className="w-full min-w-0 sm:w-56" placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select value={status} onValueChange={(value) => setStatus(value as 'all' | CertificationStatus)}>
            <SelectTrigger className="w-full sm:w-44">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="valid">Valid</SelectItem>
              <SelectItem value="expiring_soon">Expiring soon</SelectItem>
              <SelectItem value="expired">Expired</SelectItem>
              <SelectItem value="missing">Missing</SelectItem>
            </SelectContent>
          </Select>
          <NativeSelect
            className="w-full sm:w-44"
            value={type}
            aria-label="Type"
            onChange={(event) => setType(event.target.value)}
          >
            <option value="all">All types</option>
            {CERTIFICATION_TYPES.map((certType) => (
              <option key={certType} value={certType}>
                {certType}
              </option>
            ))}
          </NativeSelect>
          <Dialog
            open={createOpen}
            onOpenChange={(open) => {
              setCreateOpen(open)
              if (!open) setProofFile(null)
            }}
          >
            <DialogTrigger asChild>
              <Button className="w-full sm:w-auto">Add certification</Button>
            </DialogTrigger>
            <DialogContent className="max-h-[85vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Add certification</DialogTitle>
              </DialogHeader>
              <form
                className="space-y-3"
                onSubmit={form.handleSubmit(async (values) => {
                  try {
                    if (!proofFile) {
                      toast.error('Upload a proof file (PDF or image) for this certification.')
                      return
                    }
                    const payload = {
                      ...values,
                      profile_id: canManage ? values.profile_id : profile!.id,
                    }
                    await createCertification.mutateAsync({ values: payload, file: proofFile })
                    toast.success('Certification added')
                    form.reset({
                      name: '',
                      certification_type: 'OSHA',
                      profile_id: profile?.id ?? '',
                      issue_date: '',
                      expiration_date: '',
                      notes: '',
                    })
                    setProofFile(null)
                    setCreateOpen(false)
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : 'Create failed')
                  }
                })}
              >
                <div className="space-y-1">
                  <Label>Name</Label>
                  <Input {...form.register('name')} />
                  {form.formState.errors.name ? (
                    <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                  ) : null}
                </div>
                <div className="space-y-1">
                  <Label>Type</Label>
                  <Select
                    value={form.watch('certification_type')}
                    onValueChange={(value) => form.setValue('certification_type', value)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CERTIFICATION_TYPES.map((certType) => (
                        <SelectItem key={certType} value={certType}>
                          {certType}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {canManage ? (
                  <div className="space-y-1">
                    <Label>Worker</Label>
                    <Select
                      value={form.watch('profile_id')}
                      onValueChange={(value) => form.setValue('profile_id', value)}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select worker" />
                      </SelectTrigger>
                      <SelectContent>
                        {workers.map((person) => (
                          <SelectItem key={person.id} value={person.id}>
                            {fullName(person.first_name, person.last_name)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Issue date</Label>
                    <Input type="date" {...form.register('issue_date')} />
                  </div>
                  <div className="space-y-1">
                    <Label>Expiration date</Label>
                    <Input type="date" {...form.register('expiration_date')} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Proof file</Label>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <FilePickerButton
                      accept={resolvedDocumentUploadAccept()}
                      label={proofFile ? 'Change proof file' : 'Upload proof file'}
                      size="sm"
                      variant="outline"
                      multiple={false}
                      onFile={(selected) => setProofFile(selected)}
                    />
                    <p className="text-sm text-muted-foreground">
                      {proofFile ? proofFile.name : 'No file selected yet'}
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Required. Upload PDF or image proof of the certification.
                  </p>
                </div>
                <div className="space-y-1">
                  <Label>Notes</Label>
                  <Textarea {...form.register('notes')} />
                </div>
                <Button type="submit" disabled={createCertification.isPending}>
                  {createCertification.isPending ? 'Saving…' : 'Save'}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Valid" value={alertCounts.valid} />
        <SummaryCard label="Expiring soon" value={alertCounts.expiring} tone="warning" />
        <SummaryCard label="Expired" value={alertCounts.expired} tone="danger" />
        <SummaryCard label="Missing dates" value={alertCounts.missing} />
      </div>

      {canManage ? (
        certifications.length === 0 ? (
          <EmptyState
            title="No certifications found"
            description="Add OSHA, CPR, equipment, or trade credentials with a proof file to start tracking."
          />
        ) : (
          <CertificationGrid
            list={list}
            canManage={canManage}
            viewerId={profile?.id}
            focusCertId={focusCertId}
            workers={workers}
            updateCertification={updateCertification}
            deleteCertification={deleteCertification}
          />
        )
      ) : (
        <div className="space-y-8">
          <CertificationSourceSection
            title="Uploaded by Tamay"
            description="Certifications and files Tamay added to your record. Request a delete if something should be removed."
            emptyTitle="No company certifications yet"
            emptyDescription="When Tamay uploads OSHA, licenses, W-2s, or other files for you, they show up here."
            list={companyList}
            canManage={false}
            viewerId={profile?.id}
            focusCertId={focusCertId}
            workers={workers}
            updateCertification={updateCertification}
            deleteCertification={deleteCertification}
          >
            {showAllTypes ? <DocumentsLibrary variant="personal" uploader="company" compact /> : null}
          </CertificationSourceSection>
          <CertificationSourceSection
            title="Your certifications"
            description="Credentials you uploaded yourself. Add or edit these anytime. Delete sends a Pending request to admin."
            emptyTitle="You have not uploaded certifications yet"
            emptyDescription="Use Add certification to upload your own OSHA, CPR, equipment, or trade proof."
            list={ownList}
            canManage={false}
            viewerId={profile?.id}
            focusCertId={focusCertId}
            workers={workers}
            updateCertification={updateCertification}
            deleteCertification={deleteCertification}
          />
        </div>
      )}

      {canManage || !showAllTypes ? null : (
        <div className="border-t border-border pt-8">
          <DocumentsLibrary variant="personal" uploader="self" />
        </div>
      )}
    </div>
  )
}

function CertificationSourceSection({
  title,
  description,
  emptyTitle,
  emptyDescription,
  list,
  canManage,
  viewerId,
  focusCertId,
  workers,
  updateCertification,
  deleteCertification,
  children,
}: {
  title: string
  description: string
  emptyTitle: string
  emptyDescription: string
  list: ReturnType<typeof useListPreview<Certification>>
  canManage: boolean
  viewerId?: string
  focusCertId?: string | null
  workers: Array<{ id: string; first_name: string; last_name: string }>
  updateCertification: ReturnType<typeof useUpdateCertification>
  deleteCertification: ReturnType<typeof useDeleteCertification>
  children?: ReactNode
}) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-display text-2xl font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {list.total === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <CertificationGrid
          list={list}
          canManage={canManage}
          viewerId={viewerId}
          focusCertId={focusCertId}
          workers={workers}
          updateCertification={updateCertification}
          deleteCertification={deleteCertification}
        />
      )}
      {children}
    </section>
  )
}

function CertificationGrid({
  list,
  canManage,
  viewerId,
  focusCertId,
  workers,
  updateCertification,
  deleteCertification,
}: {
  list: ReturnType<typeof useListPreview<Certification>>
  canManage: boolean
  viewerId?: string
  focusCertId?: string | null
  workers: Array<{ id: string; first_name: string; last_name: string }>
  updateCertification: ReturnType<typeof useUpdateCertification>
  deleteCertification: ReturnType<typeof useDeleteCertification>
}) {
  const { profile } = useAuth()
  const requestDelete = useRequestCertificationDelete()
  const reviewDelete = useReviewDocumentDelete()
  const { data: pendingDeleteRequests = [] } = usePendingDocumentDeleteRequests()
  const pendingByCertId = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of pendingDeleteRequests) {
      if (item.certification_id) map.set(item.certification_id, item.id)
    }
    return map
  }, [pendingDeleteRequests])
  const [deleteTarget, setDeleteTarget] = useState<Certification | null>(null)
  const [deleteReason, setDeleteReason] = useState('')
  const canApproveDeletes = canAccessAdmin(profile?.role)
  const canRequestDelete = canRequestCertificationDelete(profile)

  useEffect(() => {
    if (!focusCertId) return
    list.revealAll()
    return scheduleScrollToId(`cert-${focusCertId}`)
  }, [focusCertId, list.revealAll, list.total])

  return (
    <div className="space-y-3">
      <div className="grid gap-4 lg:grid-cols-2">
        {list.visible.map((cert) => {
          const selfUploaded = isSelfUploadedCertification(cert, viewerId)
          const pending = pendingByCertId.has(cert.id)
          return (
            <CertificationCard
              key={cert.id}
              cert={cert}
              canManage={canManage}
              canEdit={canManage || selfUploaded}
              canRemove={canManage && !pending}
              canRequestDelete={canRequestDelete}
              canApproveDelete={canApproveDeletes && pending}
              deletePending={pending}
              focused={focusCertId === cert.id}
              sourceLabel={canManage ? null : selfUploaded ? 'Yours' : 'From Tamay'}
              workers={workers}
              onSave={async (values, file) => {
                try {
                  const { fileWarning } = await updateCertification.mutateAsync({ id: cert.id, values, file })
                  toast.success('Certification updated')
                  if (fileWarning) toast.warning(fileWarning)
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Update failed')
                }
              }}
              onDelete={async () => {
                if (!confirmAction(`Remove certification "${cert.name}"? This record will be moved to Recovery Center and can be restored by authorized management.`)) return
                try {
                  const { fileWarning } = await deleteCertification.mutateAsync(cert)
                  toast.success('Certification removed')
                  if (fileWarning) toast.warning(fileWarning)
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Remove failed')
                }
              }}
              onRequestDelete={() => {
                setDeleteReason('')
                setDeleteTarget(cert)
              }}
              onResolveDelete={async (approve) => {
                const requestId = pendingByCertId.get(cert.id)
                if (!requestId) return
                if (
                  !confirmAction(
                    approve
                      ? 'Approve this delete? The certification will be removed.'
                      : 'Deny this delete request? The certification will stay.',
                  )
                ) {
                  return
                }
                try {
                  await reviewDelete.mutateAsync({ requestId, approve })
                  toast.success(approve ? 'Certification deleted' : 'Delete request denied')
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Could not review the request')
                }
              }}
              onViewProof={async () => {
                try {
                  const url = await createCertificationProofUrl(cert.document_url)
                  window.open(url, '_blank', 'noopener,noreferrer')
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Unable to open proof file')
                }
              }}
            />
          )
        })}
      </div>
      <SeeMoreButton
        shown={list.shown}
        total={list.total}
        step={CERTIFICATIONS_STEP}
        onMore={list.showMore}
      />
      <DeleteRequestDialog
        open={Boolean(deleteTarget)}
        itemKind="certification"
        itemName={deleteTarget?.name}
        reason={deleteReason}
        submitting={requestDelete.isPending}
        onReasonChange={setDeleteReason}
        onClose={() => {
          setDeleteTarget(null)
          setDeleteReason('')
        }}
        onSubmit={() => {
          void (async () => {
            if (!deleteTarget) return
            const reason = deleteReason.trim()
            if (reason.length < 5) {
              toast.error('Please explain why this certification should be deleted.')
              return
            }
            try {
              await requestDelete.mutateAsync({ certificationId: deleteTarget.id, reason })
              toast.success('Delete request sent. Status is Pending until an admin decides.')
              setDeleteTarget(null)
              setDeleteReason('')
            } catch (error) {
              toast.error(error instanceof Error ? error.message : 'Could not send delete request')
            }
          })()
        }}
      />
    </div>
  )
}

function SummaryCard({
  label,
  value,
  tone,
}: {
  label: string
  value: number
  tone?: 'warning' | 'danger'
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p
          className={`mt-1 font-display text-3xl font-semibold ${
            tone === 'warning' ? 'text-warning' : tone === 'danger' ? 'text-destructive' : ''
          }`}
        >
          {value}
        </p>
      </CardContent>
    </Card>
  )
}

function CertificationCard({
  cert,
  canManage,
  canEdit,
  canRemove,
  canRequestDelete,
  canApproveDelete,
  deletePending,
  focused,
  sourceLabel,
  workers,
  onSave,
  onDelete,
  onRequestDelete,
  onResolveDelete,
  onViewProof,
}: {
  cert: Certification
  canManage: boolean
  canEdit: boolean
  canRemove: boolean
  canRequestDelete: boolean
  canApproveDelete: boolean
  deletePending: boolean
  focused: boolean
  sourceLabel: string | null
  workers: Array<{ id: string; first_name: string; last_name: string }>
  onSave: (values: CertificationFormValues, file?: File | null) => Promise<void>
  onDelete: () => Promise<void>
  onRequestDelete: () => void
  onResolveDelete: (approve: boolean) => Promise<void>
  onViewProof: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [proofFile, setProofFile] = useState<File | null>(null)
  const form = useForm<CertificationFormValues>({
    resolver: zodResolver(certificationSchema),
    values: {
      name: cert.name,
      certification_type: cert.certification_type,
      profile_id: cert.profile_id,
      issue_date: cert.issue_date ?? '',
      expiration_date: cert.expiration_date ?? '',
      notes: cert.notes ?? '',
    },
  })

  return (
    <Card
      id={`cert-${cert.id}`}
      className={focused ? 'border-accent bg-accent/5 ring-2 ring-accent/30' : undefined}
    >
      <CardHeader className="flex flex-row items-start justify-between space-y-0">
        <div>
          <CardTitle className="text-xl">{cert.name}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {cert.profile ? fullName(cert.profile.first_name, cert.profile.last_name) : 'Worker'} ·{' '}
            {cert.certification_type}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          {sourceLabel ? (
            <Badge variant="secondary">{sourceLabel}</Badge>
          ) : null}
          <Badge
            variant={
              cert.status === 'valid'
                ? 'success'
                : cert.status === 'expiring_soon'
                  ? 'warning'
                  : 'destructive'
            }
          >
            {certificationStatusLabel(cert.status)}
          </Badge>
          {deletePending ? <Badge variant="warning">Pending</Badge> : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>Issued: {formatDate(cert.issue_date)}</p>
        <p>Expires: {formatDate(cert.expiration_date)}</p>
        <p>Proof file: {cert.document_url ? 'Uploaded' : 'Missing'}</p>
        {cert.notes ? <p className="text-muted-foreground">{cert.notes}</p> : null}
        <div className="flex flex-wrap gap-2 pt-1">
          {cert.document_url ? (
            <Button size="sm" variant="outline" onClick={onViewProof}>
              View proof
            </Button>
          ) : null}
          {canEdit ? (
          <Dialog
            open={open}
            onOpenChange={(next) => {
              setOpen(next)
              if (!next) setProofFile(null)
            }}
          >
            <DialogTrigger asChild>
              <Button size="sm" variant="outline">
                Edit
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[85vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Edit certification</DialogTitle>
              </DialogHeader>
              <form
                className="space-y-3"
                onSubmit={form.handleSubmit(async (values) => {
                  await onSave(values, proofFile)
                  setProofFile(null)
                  setOpen(false)
                })}
              >
                <div className="space-y-1">
                  <Label>Name</Label>
                  <Input {...form.register('name')} />
                </div>
                <div className="space-y-1">
                  <Label>Type</Label>
                  <Select
                    value={form.watch('certification_type')}
                    onValueChange={(value) => form.setValue('certification_type', value)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CERTIFICATION_TYPES.map((certType) => (
                        <SelectItem key={certType} value={certType}>
                          {certType}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {canManage ? (
                  <div className="space-y-1">
                    <Label>Worker</Label>
                    <Select
                      value={form.watch('profile_id')}
                      onValueChange={(value) => form.setValue('profile_id', value)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {workers.map((person) => (
                          <SelectItem key={person.id} value={person.id}>
                            {fullName(person.first_name, person.last_name)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Issue date</Label>
                    <Input type="date" {...form.register('issue_date')} />
                  </div>
                  <div className="space-y-1">
                    <Label>Expiration date</Label>
                    <Input type="date" {...form.register('expiration_date')} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Replace proof file (optional)</Label>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <FilePickerButton
                      accept={resolvedDocumentUploadAccept()}
                      label={proofFile ? 'Change proof file' : 'Upload proof file'}
                      size="sm"
                      variant="outline"
                      multiple={false}
                      onFile={(selected) => setProofFile(selected)}
                    />
                    <p className="text-sm text-muted-foreground">
                      {proofFile ? proofFile.name : 'No new file selected'}
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {cert.document_url
                      ? 'Leave empty to keep the current proof file.'
                      : 'Upload a PDF or image as proof.'}
                  </p>
                </div>
                <div className="space-y-1">
                  <Label>Notes</Label>
                  <Textarea {...form.register('notes')} />
                </div>
                <Button type="submit">Save changes</Button>
              </form>
            </DialogContent>
          </Dialog>
          ) : null}
          {canApproveDelete ? (
            <>
              <Button size="sm" onClick={() => void onResolveDelete(true)}>
                Approve delete
              </Button>
              <Button size="sm" variant="outline" onClick={() => void onResolveDelete(false)}>
                Deny
              </Button>
            </>
          ) : canRemove ? (
            <Button size="sm" variant="destructive" onClick={onDelete}>
              Remove
            </Button>
          ) : canRequestDelete ? (
            <Button size="sm" variant="destructive" disabled={deletePending} onClick={onRequestDelete}>
              Delete
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
