import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  createMaterialFinishPhotoSignedUrl,
  useProjectMaterialFinishes,
} from '@/features/data/material-finishes'
import {
  materialFinishCategoryLabel,
  materialFinishHeadline,
} from '@/lib/material-finishes'
import type { ProjectMaterialFinish } from '@/types/database'

function ClientPhoto({ storagePath, alt }: { storagePath: string; alt: string }) {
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

  if (!url) {
    return <div className="aspect-square rounded-xl bg-muted" aria-hidden />
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl">
      <img src={url} alt={alt} className="aspect-square w-full object-cover" />
    </a>
  )
}

export function ClientMaterialFinishes({ projectId }: { projectId: string }) {
  const { data: rows = [], isLoading, isError } = useProjectMaterialFinishes(projectId)
  const [active, setActive] = useState<ProjectMaterialFinish | null>(null)

  // RLS already filters to client-visible; keep a client-side guard too.
  const visible = useMemo(
    () => rows.filter((row) => row.visible_to_client && !row.archived_at),
    [rows],
  )

  const grouped = useMemo(() => {
    const map = new Map<string, ProjectMaterialFinish[]>()
    for (const row of visible) {
      const key = row.room_location || 'Home'
      const list = map.get(key) ?? []
      list.push(row)
      map.set(key, list)
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b))
  }, [visible])

  if (isLoading) {
    return (
      <section className="rounded-2xl border border-border/80 bg-white p-4 shadow-sm">
        <p className="font-display text-lg font-semibold tracking-tight">Materials &amp; Finishes</p>
        <p className="mt-1 text-sm text-muted-foreground">Loading…</p>
      </section>
    )
  }

  if (isError || visible.length === 0) {
    return null
  }

  return (
    <>
      <section
        id="client-materials-finishes"
        className="rounded-2xl border border-border/80 bg-white p-4 shadow-sm sm:p-5"
      >
        <div className="mb-4">
          <p className="font-display text-lg font-semibold tracking-tight">
            Your Home — Materials &amp; Finishes
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Product colors, finishes, and reference photos for your home.
          </p>
        </div>

        <div className="space-y-5">
          {grouped.map(([room, items]) => (
            <div key={room} className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                {room}
              </h3>
              <ul className="space-y-2">
                {items.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-border/80 px-3 py-3 text-left transition hover:border-primary/30 hover:bg-[#fbfcff]"
                      onClick={() => setActive(row)}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          {materialFinishCategoryLabel(row.category)}
                        </p>
                        <p className="truncate font-medium text-primary">
                          {materialFinishHeadline(row)}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs font-medium text-accent">View</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <Dialog open={Boolean(active)} onOpenChange={(open) => !open && setActive(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          {active ? (
            <>
              <DialogHeader>
                <DialogTitle>{materialFinishCategoryLabel(active.category)}</DialogTitle>
              </DialogHeader>
              <div className="space-y-3 text-sm">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">
                  {active.room_location}
                </p>
                {active.manufacturer_brand ? (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Brand
                    </p>
                    <p>{active.manufacturer_brand}</p>
                  </div>
                ) : null}
                {active.product_name ? (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Product
                    </p>
                    <p>{active.product_name}</p>
                  </div>
                ) : null}
                {active.color_finish ? (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Color / Finish
                    </p>
                    <p>{active.color_finish}</p>
                  </div>
                ) : null}
                {active.product_sku_model ? (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      SKU / Model
                    </p>
                    <p>{active.product_sku_model}</p>
                  </div>
                ) : null}
                {active.supplier ? (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Supplier
                    </p>
                    <p>{active.supplier}</p>
                  </div>
                ) : null}
                {active.notes ? (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Notes
                    </p>
                    <p className="whitespace-pre-wrap">{active.notes}</p>
                  </div>
                ) : null}
                {(active.photos?.length ?? 0) > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Photos
                    </p>
                    <ul className="grid grid-cols-2 gap-2">
                      {active.photos!.map((photo) => (
                        <li key={photo.id}>
                          <ClientPhoto storagePath={photo.storage_path} alt="Finish photo" />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <Button
                  variant="outline"
                  className="min-h-11 w-full"
                  onClick={() => setActive(null)}
                >
                  Close
                </Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
