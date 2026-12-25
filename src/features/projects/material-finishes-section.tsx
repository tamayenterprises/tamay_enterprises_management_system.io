import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { CloseoutPhotoPicker } from '@/features/closeout/closeout-photo-picker'
import {
  createMaterialFinishPhotoSignedUrl,
  useArchiveMaterialFinish,
  useCreateMaterialFinish,
  useDeleteMaterialFinishPhoto,
  useProjectMaterialFinishes,
  useUpdateMaterialFinish,
} from '@/features/data/material-finishes'
import {
  MATERIAL_FINISH_CATEGORIES,
  emptyMaterialFinishForm,
  materialFinishCategoryLabel,
  materialFinishHeadline,
  validateMaterialFinishForm,
  type MaterialFinishCategory,
  type MaterialFinishFormInput,
} from '@/lib/material-finishes'
import { confirmAction } from '@/lib/uploads'
import { formatRelative, fullName, isManagementRole } from '@/lib/utils'
import type { ProjectMaterialFinish, UserRole } from '@/types/database'

function MaterialPhotoThumb({
  storagePath,
  alt,
  onRemove,
}: {
  storagePath: string
  alt: string
  onRemove?: () => void
}) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    void createMaterialFinishPhotoSignedUrl(storagePath)
      .then((signed) => {
        if (!cancelled) setUrl(signed)
      })
      .catch(() => {
        if (!cancelled) setUrl(null)
      })
    return () => {
      cancelled = true
    }
  }, [storagePath])

  return (
    <li className="relative aspect-square overflow-hidden rounded-md border border-border bg-muted">
      {url ? <img src={url} alt={alt} className="h-full w-full object-cover" /> : null}
      {onRemove ? (
        <button
          type="button"
          className="absolute right-1 top-1 rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-medium shadow"
          onClick={onRemove}
        >
          Remove
        </button>
      ) : null}
    </li>
  )
}

function MaterialFinishFormFields({
  form,
  setForm,
  photos,
  setPhotos,
  errors,
  disabled,
}: {
  form: MaterialFinishFormInput
  setForm: (next: MaterialFinishFormInput) => void
  photos: File[]
  setPhotos: (photos: File[]) => void
  errors: string[]
  disabled?: boolean
}) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Category</Label>
          <Select
            value={form.category || undefined}
            disabled={disabled}
            onValueChange={(value) =>
              setForm({ ...form, category: value as MaterialFinishCategory })
            }
          >
            <SelectTrigger className="min-h-11">
              <SelectValue placeholder="Select category" />
            </SelectTrigger>
            <SelectContent>
              {MATERIAL_FINISH_CATEGORIES.map((category) => (
                <SelectItem key={category} value={category}>
                  {materialFinishCategoryLabel(category)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errors.includes('category') ? (
            <p className="text-xs text-destructive">Category is required</p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mf-room">Room / Location</Label>
          <Input
            id="mf-room"
            className="min-h-11"
            value={form.roomLocation}
            disabled={disabled}
            placeholder="Primary Bathroom"
            onChange={(event) => setForm({ ...form, roomLocation: event.target.value })}
          />
          {errors.includes('room_location') ? (
            <p className="text-xs text-destructive">Room / Location is required</p>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="mf-product">Product Name</Label>
          <Input
            id="mf-product"
            className="min-h-11"
            value={form.productName}
            disabled={disabled}
            placeholder="White Dove"
            onChange={(event) => setForm({ ...form, productName: event.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mf-brand">Manufacturer / Brand</Label>
          <Input
            id="mf-brand"
            className="min-h-11"
            value={form.manufacturerBrand}
            disabled={disabled}
            placeholder="Benjamin Moore"
            onChange={(event) => setForm({ ...form, manufacturerBrand: event.target.value })}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="mf-color">Color / Finish</Label>
          <Input
            id="mf-color"
            className="min-h-11"
            value={form.colorFinish}
            disabled={disabled}
            placeholder="OC-17 / Eggshell"
            onChange={(event) => setForm({ ...form, colorFinish: event.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mf-sku">Product / SKU / Model</Label>
          <Input
            id="mf-sku"
            className="min-h-11"
            value={form.productSkuModel}
            disabled={disabled}
            placeholder="SKU or model #"
            onChange={(event) => setForm({ ...form, productSkuModel: event.target.value })}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="mf-supplier">Supplier</Label>
        <Input
          id="mf-supplier"
          className="min-h-11"
          value={form.supplier}
          disabled={disabled}
          placeholder="Optional"
          onChange={(event) => setForm({ ...form, supplier: event.target.value })}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="mf-notes">Notes</Label>
        <Textarea
          id="mf-notes"
          value={form.notes}
          disabled={disabled}
          rows={3}
          placeholder="Sheen, thickness, edge profile, lot number…"
          onChange={(event) => setForm({ ...form, notes: event.target.value })}
        />
      </div>

      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="h-5 w-5 accent-primary"
          checked={form.visibleToClient}
          disabled={disabled}
          onChange={(event) => setForm({ ...form, visibleToClient: event.target.checked })}
        />
        Client Visible
      </label>

      <CloseoutPhotoPicker
        photos={photos}
        onChange={setPhotos}
        disabled={disabled}
        helpText="Add label, can, box, or installed-product photos. Phone camera works."
      />
      {errors.includes('identifying_info') ? (
        <p className="text-xs text-destructive">
          Add a product detail (name, brand, color, SKU, notes) or at least one photo.
        </p>
      ) : null}
    </div>
  )
}

function formFromRow(row: ProjectMaterialFinish): MaterialFinishFormInput {
  return {
    category: row.category,
    roomLocation: row.room_location,
    productName: row.product_name ?? '',
    manufacturerBrand: row.manufacturer_brand ?? '',
    colorFinish: row.color_finish ?? '',
    productSkuModel: row.product_sku_model ?? '',
    supplier: row.supplier ?? '',
    notes: row.notes ?? '',
    visibleToClient: row.visible_to_client,
  }
}

export function ProjectMaterialFinishesSection({
  projectId,
  viewerRole,
  canEdit,
}: {
  projectId: string
  viewerRole?: UserRole | null
  canEdit: boolean
}) {
  const { data: rows = [], isLoading, isError } = useProjectMaterialFinishes(projectId)
  const createFinish = useCreateMaterialFinish()
  const updateFinish = useUpdateMaterialFinish()
  const archiveFinish = useArchiveMaterialFinish()
  const deletePhoto = useDeleteMaterialFinishPhoto()

  const [createOpen, setCreateOpen] = useState(false)
  const [editRow, setEditRow] = useState<ProjectMaterialFinish | null>(null)
  const [form, setForm] = useState<MaterialFinishFormInput>(emptyMaterialFinishForm)
  const [photos, setPhotos] = useState<File[]>([])
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [roomFilter, setRoomFilter] = useState<string>('all')
  const [search, setSearch] = useState('')

  const rooms = useMemo(() => {
    const set = new Set(rows.map((row) => row.room_location.trim()).filter(Boolean))
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [rows])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((row) => {
      if (categoryFilter !== 'all' && row.category !== categoryFilter) return false
      if (roomFilter !== 'all' && row.room_location !== roomFilter) return false
      if (!q) return true
      const haystack = [
        row.room_location,
        row.category,
        row.product_name,
        row.manufacturer_brand,
        row.color_finish,
        row.product_sku_model,
        row.supplier,
        row.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [rows, categoryFilter, roomFilter, search])

  const grouped = useMemo(() => {
    const map = new Map<string, ProjectMaterialFinish[]>()
    for (const row of filtered) {
      const key = row.room_location || 'Unspecified'
      const list = map.get(key) ?? []
      list.push(row)
      map.set(key, list)
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b))
  }, [filtered])

  const busy = createFinish.isPending || updateFinish.isPending || archiveFinish.isPending
  const management = isManagementRole(viewerRole)

  async function submitCreate() {
    const errors = validateMaterialFinishForm(form, photos.length)
    if (errors.length) {
      toast.error('Complete category, room, and at least one identifying detail or photo')
      return
    }
    try {
      const saved = await createFinish.mutateAsync({
        projectId,
        category: form.category as MaterialFinishCategory,
        roomLocation: form.roomLocation,
        productName: form.productName,
        manufacturerBrand: form.manufacturerBrand,
        colorFinish: form.colorFinish,
        productSkuModel: form.productSkuModel,
        supplier: form.supplier,
        notes: form.notes,
        visibleToClient: form.visibleToClient,
        photos,
      })
      if (saved.__photoFailures?.length) {
        toast.warning(
          `Saved, but ${saved.__photoFailures.length} photo(s) failed: ${saved.__photoFailures.join(', ')}`,
        )
      } else {
        toast.success('Material / finish saved')
      }
      setCreateOpen(false)
      setForm(emptyMaterialFinishForm())
      setPhotos([])
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save material')
    }
  }

  async function submitEdit() {
    if (!editRow) return
    const errors = validateMaterialFinishForm(form, photos.length + (editRow.photos?.length ?? 0))
    if (errors.length) {
      toast.error('Complete category, room, and at least one identifying detail or photo')
      return
    }
    try {
      const saved = await updateFinish.mutateAsync({
        id: editRow.id,
        projectId,
        category: form.category as MaterialFinishCategory,
        roomLocation: form.roomLocation,
        productName: form.productName,
        manufacturerBrand: form.manufacturerBrand,
        colorFinish: form.colorFinish,
        productSkuModel: form.productSkuModel,
        supplier: form.supplier,
        notes: form.notes,
        visibleToClient: form.visibleToClient,
        photos,
      })
      if (saved.__photoFailures?.length) {
        toast.warning(
          `Updated, but ${saved.__photoFailures.length} photo(s) failed: ${saved.__photoFailures.join(', ')}`,
        )
      } else {
        toast.success('Material / finish updated')
      }
      setEditRow(null)
      setPhotos([])
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update material')
    }
  }

  const createErrors = validateMaterialFinishForm(form, photos.length)
  const editErrors = editRow
    ? validateMaterialFinishForm(form, photos.length + (editRow.photos?.length ?? 0))
    : []

  return (
    <>
      <Card id="project-materials-finishes">
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle>Materials &amp; Finishes</CardTitle>
              <p className="text-sm text-muted-foreground">
                Paint, tile, fixtures, and product details for future repairs and matching.
              </p>
            </div>
            {canEdit ? (
              <Button
                size="sm"
                className="min-h-11"
                onClick={() => {
                  setForm(emptyMaterialFinishForm())
                  setPhotos([])
                  setCreateOpen(true)
                }}
              >
                + Add Material / Finish
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-3">
            <Input
              className="min-h-11"
              placeholder="Search…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="min-h-11">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {MATERIAL_FINISH_CATEGORIES.map((category) => (
                  <SelectItem key={category} value={category}>
                    {materialFinishCategoryLabel(category)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={roomFilter} onValueChange={setRoomFilter}>
              <SelectTrigger className="min-h-11">
                <SelectValue placeholder="Room" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All rooms</SelectItem>
                {rooms.map((room) => (
                  <SelectItem key={room} value={room}>
                    {room}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
          {isError ? (
            <p className="text-sm text-destructive">
              Could not load Materials &amp; Finishes. Confirm the database migration is installed.
            </p>
          ) : null}
          {!isLoading && !isError && filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground">No materials recorded yet.</p>
          ) : null}

          <div className="space-y-5">
            {grouped.map(([room, items]) => (
              <div key={room} className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {room}
                </h3>
                <ul className="space-y-2">
                  {items.map((row) => (
                    <li
                      key={row.id}
                      className="rounded-md border border-border px-3 py-3 text-sm"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline">{materialFinishCategoryLabel(row.category)}</Badge>
                            {row.visible_to_client ? (
                              <Badge variant="outline">Client visible</Badge>
                            ) : (
                              <Badge variant="outline">Internal</Badge>
                            )}
                          </div>
                          <p className="font-medium text-primary">{materialFinishHeadline(row)}</p>
                          {row.supplier ? (
                            <p className="text-xs text-muted-foreground">Supplier: {row.supplier}</p>
                          ) : null}
                          {row.notes ? (
                            <p className="whitespace-pre-wrap text-muted-foreground">{row.notes}</p>
                          ) : null}
                          <p className="text-xs text-muted-foreground">
                            Added {formatRelative(row.created_at)}
                            {row.added_by_profile
                              ? ` · ${fullName(row.added_by_profile.first_name, row.added_by_profile.last_name)}`
                              : ''}
                          </p>
                          {(row.photos?.length ?? 0) > 0 ? (
                            <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                              {row.photos!.map((photo) => (
                                <MaterialPhotoThumb
                                  key={photo.id}
                                  storagePath={photo.storage_path}
                                  alt="Material photo"
                                  onRemove={
                                    canEdit
                                      ? () => {
                                          if (
                                            !confirmAction(
                                              'This record will be moved to Recovery Center and can be restored by authorized management.',
                                            )
                                          ) {
                                            return
                                          }
                                          void deletePhoto
                                            .mutateAsync({ photo, projectId })
                                            .then(() => toast.success('Photo removed'))
                                            .catch((error) =>
                                              toast.error(
                                                error instanceof Error
                                                  ? error.message
                                                  : 'Could not remove photo',
                                              ),
                                            )
                                        }
                                      : undefined
                                  }
                                />
                              ))}
                            </ul>
                          ) : null}
                        </div>
                        {canEdit ? (
                          <div className="flex shrink-0 flex-col gap-2 sm:items-end">
                            <Button
                              size="sm"
                              variant="outline"
                              className="min-h-11 w-full sm:w-auto"
                              onClick={() => {
                                setEditRow(row)
                                setForm(formFromRow(row))
                                setPhotos([])
                              }}
                            >
                              Edit
                            </Button>
                            {management ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="min-h-11 w-full sm:w-auto"
                                disabled={archiveFinish.isPending}
                                onClick={() => {
                                  if (!confirmAction('This record will be moved to Recovery Center and can be restored by authorized management.')) return
                                  void archiveFinish
                                    .mutateAsync({ id: row.id, projectId })
                                    .then(() => toast.success('Material archived'))
                                    .catch((error) =>
                                      toast.error(
                                        error instanceof Error
                                          ? error.message
                                          : 'Could not archive',
                                      ),
                                    )
                                }}
                              >
                                Archive
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Material / Finish</DialogTitle>
          </DialogHeader>
          <MaterialFinishFormFields
            form={form}
            setForm={setForm}
            photos={photos}
            setPhotos={setPhotos}
            errors={createErrors}
            disabled={busy}
          />
          <Button className="min-h-11 w-full" disabled={busy} onClick={() => void submitCreate()}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editRow)}
        onOpenChange={(open) => {
          if (!open) {
            setEditRow(null)
            setPhotos([])
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Material / Finish</DialogTitle>
          </DialogHeader>
          <MaterialFinishFormFields
            form={form}
            setForm={setForm}
            photos={photos}
            setPhotos={setPhotos}
            errors={editErrors}
            disabled={busy}
          />
          {(editRow?.photos?.length ?? 0) > 0 ? (
            <div className="space-y-2">
              <p className="text-sm font-medium">Saved photos</p>
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {editRow!.photos!.map((photo) => (
                  <MaterialPhotoThumb
                    key={photo.id}
                    storagePath={photo.storage_path}
                    alt="Saved material photo"
                  />
                ))}
              </ul>
            </div>
          ) : null}
          <Button className="min-h-11 w-full" disabled={busy} onClick={() => void submitEdit()}>
            {busy ? 'Saving…' : 'Save changes'}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  )
}
