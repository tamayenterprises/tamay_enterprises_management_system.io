import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useSetRecoveryAdministratorAccess } from '@/features/data/recovery-center'
import type { Profile } from '@/types/database'

export function RecoveryAdministratorAccess({ user }: { user: Profile }) {
  const updateAccess = useSetRecoveryAdministratorAccess()
  const [canRestore, setCanRestore] = useState(Boolean(user.recovery_can_restore))
  const [canPermanentDelete, setCanPermanentDelete] = useState(Boolean(user.recovery_can_permanent_delete))

  useEffect(() => {
    setCanRestore(Boolean(user.recovery_can_restore))
    setCanPermanentDelete(Boolean(user.recovery_can_permanent_delete))
  }, [user.id, user.recovery_can_restore, user.recovery_can_permanent_delete])

  if (user.role !== 'admin' && user.role !== 'project_manager') return null

  return (
    <div className="rounded-md border border-primary/30 bg-[#fbfcff] px-3 py-3">
      <p className="text-sm font-medium">Recovery Center authorization</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Admin always has full Recovery Center control. Grant restore or permanent delete to a project manager without
        creating a new role. Financial payment restore stays admin-only.
      </p>
      {user.role === 'admin' ? (
        <p className="mt-2 text-xs text-muted-foreground">This admin already has full Recovery Center access.</p>
      ) : (
        <>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--color-accent)]"
              checked={canRestore}
              onChange={(event) => setCanRestore(event.target.checked)}
            />
            Restore eligible non-financial records
          </label>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--color-accent)]"
              checked={canPermanentDelete}
              onChange={(event) => setCanPermanentDelete(event.target.checked)}
            />
            Permanently delete eligible records
          </label>
          <Button
            size="sm"
            className="mt-3 min-h-11 w-full sm:w-auto"
            disabled={updateAccess.isPending}
            onClick={async () => {
              try {
                await updateAccess.mutateAsync({
                  profileId: user.id,
                  canRestore,
                  canPermanentDelete,
                })
                toast.success('Recovery Center authorization updated')
              } catch (error) {
                toast.error(error instanceof Error ? error.message : 'Could not update Recovery Center authorization')
              }
            }}
          >
            Save Recovery Center authorization
          </Button>
        </>
      )}
    </div>
  )
}
