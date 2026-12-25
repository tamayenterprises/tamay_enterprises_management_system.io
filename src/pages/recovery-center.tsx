import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { CompactAccordion } from '@/components/ui/compact-accordion'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { LoadingState } from '@/components/ui/loading-state'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuth } from '@/features/auth/auth-hooks'
import {
  useInspectRecoveryRecord,
  usePermanentlyDeleteRecoveryRecord,
  useRecoveryCenterItems,
  useRegisterHistoricalRecoveryRecords,
  useRestoreProjectPayment,
  useRestoreRecoveryRecord,
  type RecoveryCenterItem,
} from '@/features/data/recovery-center'
import { RecoveryConfirmDialog } from '@/features/recovery/confirm-dialog'
import { useFinanceProofViewer } from '@/features/projects/finance-proof-viewer'
import { createDocumentSignedUrl } from '@/features/data/documents'
import { formatUnknownError } from '@/lib/auth-errors'
import { formatCurrency, paymentMethodLabel, paymentStatusLabel } from '@/lib/project-finance'
import {
  canPermanentlyDeleteAsAdministrator,
  canPermanentlyDeleteRecoveryRecord,
  canRestoreFinancialPayments,
  canRestoreRecoveryRecord,
  evaluatePaymentRestoreEligibility,
  isProtectedRecoveryRecord,
  PERMANENT_DELETE_CONFIRMATION,
  RECOVERY_DEPARTMENTS,
  RESTORE_PAYMENT_CONFIRMATION,
  RESTORE_PROFILE_CONFIRMATION,
  RESTORE_RECORD_CONFIRMATION,
  recoveryDepartmentLabel,
  recoveryRecordTypeLabel,
  SUPPORTED_RECOVERY_RECORD_TYPES,
} from '@/lib/recovery-center'
import { formatDate } from '@/lib/utils'
import type { DocumentRecord } from '@/types/database'

type TabKey = 'pending' | 'restored' | 'deleted'

function RecoveryRecordCard({
  item,
  tab,
  canRestore,
  canPermanentDelete,
  canRestorePayments,
  expanded,
  onRestore,
  onPermanentDelete,
  onReviewConflict,
  onViewProof,
  onPreviewFile,
}: {
  item: RecoveryCenterItem
  tab: TabKey
  canRestore: boolean
  canPermanentDelete: boolean
  canRestorePayments: boolean
  expanded: boolean
  onRestore: () => void
  onPermanentDelete: () => void
  onReviewConflict: () => void
  onViewProof: () => void
  onPreviewFile: () => void
}) {
  const inspect = useInspectRecoveryRecord(expanded && item.registry?.id ? item.registry.id : null)
  const paymentEligibility = item.payment
    ? evaluatePaymentRestoreEligibility({
        role: canRestorePayments ? 'admin' : 'project_manager',
        payment: item.payment,
        previousStatus: item.previousStatus,
        siblingPayments: item.conflicts,
      })
    : null
  const protectedRecord = isProtectedRecoveryRecord(item.protection)
  const eligibleDelete =
    canPermanentDelete &&
    canPermanentlyDeleteRecoveryRecord({
      recordType: item.recordType,
      protectionClassification: item.protection,
      paymentStatus: item.payment?.status,
      recoveryStatus: item.recoveryStatus,
    })

  return (
    <CompactAccordion
      title={item.title}
      summary={`${recoveryDepartmentLabel(item.department)} · ${recoveryRecordTypeLabel(item.recordType)}${
        item.project ? ` · ${item.project.name}` : ''
      } · ${item.removedByName ?? 'Unknown'} · ${item.removedAt ? formatDate(item.removedAt) : 'Unknown date'}`}
      defaultOpen={expanded}
      expandLabel="View details ▼"
      collapseLabel="Hide details ▲"
    >
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="outline">{recoveryRecordTypeLabel(item.recordType)}</Badge>
          <Badge variant="secondary">{recoveryDepartmentLabel(item.department)}</Badge>
          {protectedRecord ? (
            <Badge className="border-[#f2c94c] bg-[#f2c94c]/20 text-[#0b3c5d]">Protected</Badge>
          ) : (
            <Badge variant="outline">Eligible</Badge>
          )}
          {item.historicalWithoutRegistry ? <Badge variant="secondary">Historical</Badge> : null}
          {tab === 'restored' ? <Badge variant="success">Restored</Badge> : null}
          {tab === 'deleted' ? <Badge variant="destructive">Permanently deleted</Badge> : null}
        </div>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Original location</dt>
            <dd>{item.originalLocation ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Removed by</dt>
            <dd>{item.removedByName ?? 'Unknown'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Removal reason</dt>
            <dd>{item.removalReason || 'Not recorded'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Recovery availability</dt>
            <dd>
              {tab === 'deleted'
                ? 'Permanently deleted. Only audit metadata remains.'
                : tab === 'restored'
                  ? 'Already restored to the original location.'
                  : paymentEligibility?.reason ?? 'Available for authorized restore.'}
            </dd>
          </div>
        </dl>
        {item.payment ? (
          <dl className="grid gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Original amount</dt>
              <dd>{formatCurrency(item.payment.actual_amount)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Original payment date</dt>
              <dd>{item.payment.received_on ? formatDate(item.payment.received_on) : '—'}</dd>
            </div>
          </dl>
        ) : null}
        {item.receipt ? (
          <p>
            Original receipt amount {formatCurrency(item.receipt.amount)}
            {item.receipt.received_on ? ` · ${formatDate(item.receipt.received_on)}` : ''}
          </p>
        ) : null}
        {inspect.data?.original ? (
          <div className="rounded-md border border-border px-3 py-2 text-xs text-muted-foreground">
            Original information is loaded only when this card is opened.
            {typeof inspect.data.original.name === 'string' ? ` ${inspect.data.original.name}` : ''}
            {inspect.data.original_missing ? ' The original row is no longer available.' : ''}
          </div>
        ) : null}
        {item.payment?.proof_storage_path ? (
          <Button size="sm" variant="outline" onClick={onViewProof}>
            View original payment proof
          </Button>
        ) : null}
        {['document', 'project_photo', 'client_document', 'client_photo', 'work_order_file', 'material_finish_photo', 'certification'].includes(
          item.recordType,
        ) ? (
          <Button size="sm" variant="outline" onClick={onPreviewFile}>
            Preview preserved attachment
          </Button>
        ) : null}
        {item.conflicts.length > 0 && tab === 'pending' ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950">
            <p className="font-medium">Possible replacement payment</p>
            <p className="mt-1 text-xs">
              A similar active payment exists. One-click restoration is blocked until an admin reviews both records.
            </p>
            {canRestorePayments ? (
              <Button size="sm" className="mt-2" variant="outline" onClick={onReviewConflict}>
                Review possible replacement
              </Button>
            ) : null}
          </div>
        ) : null}
        {item.audit.length > 0 ? (
          <div>
            <p className="text-xs font-medium text-muted-foreground">Historical events</p>
            <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
              {item.audit.slice(0, 8).map((event) => (
                <li key={event.id}>
                  {formatDate(event.changed_at)} · {event.field_name}: {event.old_value ?? '—'} → {event.new_value ?? '—'}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {tab === 'pending' && item.recordType === 'project_payment' && canRestorePayments && paymentEligibility?.eligible ? (
          <Button size="sm" onClick={onRestore}>
            Restore payment
          </Button>
        ) : null}
        {tab === 'pending' && item.recordType !== 'project_payment' && canRestore ? (
          <Button size="sm" onClick={onRestore} disabled={!item.registry}>
            Restore record
          </Button>
        ) : null}
        {tab === 'pending' && !item.registry ? (
          <p className="text-xs text-muted-foreground">
            This historical record is visible here. An admin can register historical recovery metadata without changing its current status.
          </p>
        ) : null}
        {tab === 'pending' && eligibleDelete ? (
          <Button size="sm" variant="destructive" onClick={onPermanentDelete} disabled={!item.registry}>
            Permanently delete
          </Button>
        ) : null}
        {tab === 'pending' && item.recordType === 'project_payment' && !canRestorePayments ? (
          <p className="text-xs text-muted-foreground">
            Project managers can review this record. Financial restoration is admin-only.
          </p>
        ) : null}
      </div>
    </CompactAccordion>
  )
}

export function RecoveryCenterPage() {
  const { profile } = useAuth()
  const { data, isLoading, isError, refetch } = useRecoveryCenterItems()
  const restorePayment = useRestoreProjectPayment()
  const restoreRecord = useRestoreRecoveryRecord()
  const permanentDelete = usePermanentlyDeleteRecoveryRecord()
  const registerHistorical = useRegisterHistoricalRecoveryRecords()
  const { openPaymentProof, viewer } = useFinanceProofViewer()
  const canRestorePayments = canRestoreFinancialPayments(profile?.role)
  const canPermanentDelete = canPermanentlyDeleteAsAdministrator(profile)
  const [tab, setTab] = useState<TabKey>('pending')
  const [search, setSearch] = useState('')
  const [department, setDepartment] = useState('all')
  const [category, setCategory] = useState('all')
  const [projectFilter, setProjectFilter] = useState('all')
  const [dateFilter, setDateFilter] = useState('')
  const [removedByFilter, setRemovedByFilter] = useState('all')
  const [restoreTarget, setRestoreTarget] = useState<RecoveryCenterItem | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<RecoveryCenterItem | null>(null)
  const [conflictTarget, setConflictTarget] = useState<RecoveryCenterItem | null>(null)
  const [selectedDuplicateId, setSelectedDuplicateId] = useState<string>('')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const source = tab === 'pending' ? data?.pending ?? [] : tab === 'restored' ? data?.restored ?? [] : data?.deleted ?? []

  const projects = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of [...(data?.pending ?? []), ...(data?.restored ?? []), ...(data?.deleted ?? [])]) {
      if (item.project) map.set(item.project.id, item.project.name)
    }
    return [...map.entries()]
  }, [data])

  const removers = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of [...(data?.pending ?? []), ...(data?.restored ?? []), ...(data?.deleted ?? [])]) {
      if (item.removedBy && item.removedByName) map.set(item.removedBy, item.removedByName)
    }
    return [...map.entries()]
  }, [data])

  const matches = (item: RecoveryCenterItem) => {
    const haystack = `${item.title} ${item.project?.name ?? ''} ${item.removalReason ?? ''} ${item.recordType}`.toLowerCase()
    if (search.trim() && !haystack.includes(search.trim().toLowerCase())) return false
    if (department !== 'all' && item.department !== department) return false
    if (category !== 'all' && item.recordType !== category) return false
    if (projectFilter !== 'all' && item.project?.id !== projectFilter) return false
    if (dateFilter && item.removedAt && !item.removedAt.startsWith(dateFilter)) return false
    if (removedByFilter !== 'all' && item.removedBy !== removedByFilter) return false
    return true
  }

  const visible = source.filter(matches)

  if (isLoading) return <LoadingState label="Loading Recovery Center..." />

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Management</p>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-primary">Recovery Center</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Review removed records from across Tamay. Original information and attachments stay preserved until an authorized restore or eligible permanent deletion.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Pending Review</CardDescription>
            <CardTitle className="text-3xl text-primary">{data?.pending.length ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Restored</CardDescription>
            <CardTitle className="text-3xl text-primary">{data?.restored.length ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Permanently Deleted</CardDescription>
            <CardTitle className="text-3xl text-primary">{data?.deleted.length ?? 0}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        {([
          ['pending', 'Pending Review'],
          ['restored', 'Restored'],
          ['deleted', 'Permanently Deleted'],
        ] as const).map(([key, label]) => (
          <Button key={key} size="sm" variant={tab === key ? 'default' : 'outline'} onClick={() => setTab(key)}>
            {label}
          </Button>
        ))}
        {profile?.role === 'admin' ? (
          <Button
            size="sm"
            variant="outline"
            disabled={registerHistorical.isPending}
            onClick={async () => {
              try {
                const count = await registerHistorical.mutateAsync()
                toast.success(`Registered ${count} historical records without changing their status`)
              } catch (error) {
                toast.error(formatUnknownError(error, 'Could not register historical records'))
              }
            }}
          >
            Register historical records
          </Button>
        ) : null}
      </div>

      <Card>
        <CardContent className="grid gap-3 pt-4 sm:grid-cols-2 lg:grid-cols-3">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search records"
            aria-label="Search recovery records"
          />
          <Select value={department} onValueChange={setDepartment}>
            <SelectTrigger aria-label="Department filter">
              <SelectValue placeholder="Department" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All departments</SelectItem>
              {RECOVERY_DEPARTMENTS.map((key) => (
                <SelectItem key={key} value={key}>
                  {recoveryDepartmentLabel(key)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger aria-label="Category filter">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {SUPPORTED_RECOVERY_RECORD_TYPES.map((key) => (
                <SelectItem key={key} value={key}>
                  {recoveryRecordTypeLabel(key)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={projectFilter} onValueChange={setProjectFilter}>
            <SelectTrigger aria-label="Project filter">
              <SelectValue placeholder="Project" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All projects</SelectItem>
              {projects.map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input type="date" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} aria-label="Date filter" />
          <Select value={removedByFilter} onValueChange={setRemovedByFilter}>
            <SelectTrigger aria-label="Removed by filter">
              <SelectValue placeholder="Removed by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Anyone</SelectItem>
              {removers.map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {isError ? (
        <div className="rounded-md border border-border px-3 py-2 text-sm text-muted-foreground">
          Recovery Center could not load. Apply the Recovery Center migrations in this environment, then retry.{' '}
          <button type="button" className="underline" onClick={() => void refetch()}>
            Retry
          </button>
        </div>
      ) : null}

      <section className="space-y-2">
        {visible.length === 0 ? (
          <EmptyState
            title={tab === 'pending' ? 'No records pending review' : tab === 'restored' ? 'No restored records yet' : 'No permanent deletion history'}
            description="Removed records appear here after they leave their normal active view."
          />
        ) : (
          visible.map((item) => (
            <div key={item.id} onFocus={() => setExpandedId(item.id)}>
              <RecoveryRecordCard
                item={item}
                tab={tab}
                canRestore={canRestoreRecoveryRecord(profile, item.recordType) || (item.recordType === 'project_payment' && canRestorePayments)}
                canPermanentDelete={canPermanentDelete}
                canRestorePayments={canRestorePayments}
                expanded={expandedId === item.id}
                onViewProof={() => item.payment && void openPaymentProof(item.payment.id, item.payment.label)}
                onPreviewFile={async () => {
                  const path = String(
                    item.registry?.metadata?.storage_path ?? item.registry?.metadata?.document_url ?? '',
                  )
                  if (!path) {
                    toast.error('Open the record details after historical registration to preview this attachment.')
                    return
                  }
                  try {
                    const url = await createDocumentSignedUrl({
                      id: item.registry?.original_record_id ?? item.id,
                      name: item.title,
                      category: 'miscellaneous',
                      mime_type: null,
                      storage_path: path,
                      project_id: item.project?.id ?? null,
                    } as DocumentRecord)
                    window.open(url, '_blank', 'noopener,noreferrer')
                  } catch (error) {
                    toast.error(formatUnknownError(error, 'Could not preview attachment'))
                  }
                }}
                onRestore={() => setRestoreTarget(item)}
                onPermanentDelete={() => setDeleteTarget(item)}
                onReviewConflict={() => {
                  setConflictTarget(item)
                  setSelectedDuplicateId(item.conflicts[0]?.id ?? '')
                }}
              />
            </div>
          ))
        )}
      </section>

      <RecoveryConfirmDialog
        open={Boolean(restoreTarget)}
        onOpenChange={(open) => {
          if (!open) setRestoreTarget(null)
        }}
        title={restoreTarget?.recordType === 'project_payment' ? 'Restore payment' : 'Restore record'}
        description={
          restoreTarget?.recordType === 'project_payment'
            ? RESTORE_PAYMENT_CONFIRMATION
            : restoreTarget?.recordType === 'profile'
              ? RESTORE_PROFILE_CONFIRMATION
              : RESTORE_RECORD_CONFIRMATION
        }
        confirmLabel={restoreTarget?.recordType === 'project_payment' ? 'Restore original payment' : 'Restore original record'}
        pending={restorePayment.isPending || restoreRecord.isPending}
        onConfirm={async () => {
          if (!restoreTarget) return
          try {
            if (restoreTarget.recordType === 'project_payment' && restoreTarget.payment) {
              await restorePayment.mutateAsync({ paymentId: restoreTarget.payment.id })
            } else if (restoreTarget.registry) {
              await restoreRecord.mutateAsync({ registryId: restoreTarget.registry.id })
            } else {
              throw new Error('Register historical recovery metadata before restoring this record.')
            }
            toast.success(
              restoreTarget.recordType === 'profile'
                ? 'Profile restored. Activate the account separately to restore login.'
                : 'Original record restored',
            )
            setRestoreTarget(null)
          } catch (error) {
            toast.error(formatUnknownError(error, 'Could not restore record'))
          }
        }}
      >
        {restoreTarget ? (
          <p className="text-sm">
            {restoreTarget.title}
            {restoreTarget.payment ? ` · ${formatCurrency(restoreTarget.payment.actual_amount)}` : ''}
            {restoreTarget.previousStatus ? ` · ${paymentStatusLabel(restoreTarget.previousStatus)}` : ''}
          </p>
        ) : null}
      </RecoveryConfirmDialog>

      <RecoveryConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Permanently delete"
        description={PERMANENT_DELETE_CONFIRMATION}
        confirmLabel="Permanently delete"
        requireReason
        reasonLabel="Permanent deletion reason"
        destructive
        pending={permanentDelete.isPending}
        onConfirm={async (reason) => {
          if (!deleteTarget?.registry) return
          try {
            await permanentDelete.mutateAsync({ registryId: deleteTarget.registry.id, reason })
            toast.success('Record permanently deleted')
            setDeleteTarget(null)
          } catch (error) {
            toast.error(formatUnknownError(error, 'Could not permanently delete record'))
          }
        }}
      >
        {deleteTarget ? (
          <p className="text-sm">
            {deleteTarget.title} · {recoveryRecordTypeLabel(deleteTarget.recordType)}. Related files stay in place if another record still references them.
          </p>
        ) : null}
      </RecoveryConfirmDialog>

      <RecoveryConfirmDialog
        open={Boolean(conflictTarget)}
        onOpenChange={(open) => {
          if (!open) setConflictTarget(null)
        }}
        title="Review possible replacement"
        description="Restoring the original payment and voiding a confirmed duplicate replacement keeps both records and all evidence. This does not refund Stripe."
        confirmLabel="Restore original and void confirmed duplicate"
        confirmDisabled={!selectedDuplicateId}
        pending={restorePayment.isPending}
        onConfirm={async () => {
          if (!conflictTarget?.payment || !selectedDuplicateId) return
          try {
            await restorePayment.mutateAsync({
              paymentId: conflictTarget.payment.id,
              confirmDuplicateId: selectedDuplicateId,
            })
            toast.success('Original payment restored and confirmed duplicate voided')
            setConflictTarget(null)
          } catch (error) {
            toast.error(formatUnknownError(error, 'Could not reconcile payments'))
          }
        }}
      >
        {conflictTarget?.payment ? (
          <div className="space-y-3 text-sm">
            <div className="rounded-md border border-border px-3 py-2">
              <p className="text-xs font-medium text-muted-foreground">Original voided payment</p>
              <p className="font-medium">{conflictTarget.payment.label}</p>
              <p className="text-xs text-muted-foreground">
                {formatCurrency(conflictTarget.payment.actual_amount)}
                {conflictTarget.payment.received_on ? ` · ${formatDate(conflictTarget.payment.received_on)}` : ''}
                {conflictTarget.payment.method ? ` · ${paymentMethodLabel(conflictTarget.payment.method)}` : ''}
              </p>
            </div>
            {conflictTarget.conflicts.map((conflict) => (
              <label key={conflict.id} className="flex cursor-pointer gap-2 rounded-md border border-border px-3 py-2">
                <input
                  type="radio"
                  name="duplicate-payment"
                  checked={selectedDuplicateId === conflict.id}
                  onChange={() => setSelectedDuplicateId(conflict.id)}
                />
                <span>
                  <span className="block font-medium">{conflict.label}</span>
                  <span className="block text-xs text-muted-foreground">
                    {formatCurrency(conflict.actual_amount)}
                    {conflict.received_on ? ` · ${formatDate(conflict.received_on)}` : ''}
                  </span>
                  <span className="block text-xs text-amber-800">{conflict.conflict_reason}</span>
                </span>
              </label>
            ))}
          </div>
        ) : null}
      </RecoveryConfirmDialog>
      {viewer}
    </div>
  )
}
