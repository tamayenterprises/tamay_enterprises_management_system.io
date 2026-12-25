import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAdminSetUserAccess, useSetWorkerStatus } from './people'

const calls: string[] = []
const profiles: Record<string, { id: string; archived_at: string | null; is_active: boolean; approval_status: string }> = {
  'worker-1': { id: 'worker-1', archived_at: '2026-12-01T00:00:00Z', is_active: false, approval_status: 'approved' },
  'client-1': { id: 'client-1', archived_at: '2026-12-01T00:00:00Z', is_active: false, approval_status: 'approved' },
  'inactive-1': { id: 'inactive-1', archived_at: null, is_active: false, approval_status: 'approved' },
  'pending-1': { id: 'pending-1', archived_at: null, is_active: false, approval_status: 'pending' },
  'revoked-1': { id: 'revoked-1', archived_at: null, is_active: false, approval_status: 'rejected' },
}

vi.mock('@/features/auth/auth-hooks', () => ({
  useAuth: () => ({ profile: { id: 'admin-1', organization_id: 'org-1', role: 'admin' } }),
}))
vi.mock('@/features/data/assignments', () => ({
  softUnassignAllForProfile: async () => 0,
}))
vi.mock('@/features/data/profile-list', () => ({
  fetchProfile: async (id: string) => profiles[id],
  listProfiles: async () => [],
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push(`rpc:${name}:${JSON.stringify(args)}`)
      const current = profiles[String(args.p_worker_id)]
      if (current && args.p_action === 'restore') current.archived_at = null
      if (current && (args.p_action === 'activate' || args.p_action === 'approve') && !current.archived_at) {
        current.is_active = true
        if (args.p_action === 'approve') current.approval_status = 'approved'
      }
      return { data: { ok: true, profile: current }, error: null }
    },
    functions: {
      invoke: async (_name: string, options: { body: { workerId: string; action: string } }) => {
        calls.push(`auth:${options.body.action}:${options.body.workerId}`)
        return { data: { ok: true }, error: null }
      },
    },
    from: (table: string) => {
      const chain: {
        payload?: Record<string, unknown>
        update: (payload: Record<string, unknown>) => typeof chain
        insert: () => typeof chain
        eq: (column: string, id: string) => typeof chain
        select: () => typeof chain
        then: (resolve: (value: { error: null }) => void) => void
      } = {
        update: (payload: Record<string, unknown>) => {
          calls.push(`${table}.update:${JSON.stringify(payload)}`)
          chain.payload = payload
          return chain
        },
        insert: () => chain,
        eq: (_column: string, id: string) => {
          const current = profiles[id]
          if (current && chain.payload) Object.assign(current, chain.payload)
          return chain
        },
        select: () => chain,
        then: (resolve: (value: { error: null }) => void) => resolve({ error: null }),
      }
      return chain
    },
  },
}))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
}

beforeEach(() => {
  calls.length = 0
  profiles['worker-1'] = { id: 'worker-1', archived_at: '2026-12-01T00:00:00Z', is_active: false, approval_status: 'approved' }
  profiles['client-1'] = { id: 'client-1', archived_at: '2026-12-01T00:00:00Z', is_active: false, approval_status: 'approved' }
  profiles['inactive-1'] = { id: 'inactive-1', archived_at: null, is_active: false, approval_status: 'approved' }
  profiles['pending-1'] = { id: 'pending-1', archived_at: null, is_active: false, approval_status: 'pending' }
  profiles['revoked-1'] = { id: 'revoked-1', archived_at: null, is_active: false, approval_status: 'rejected' }
})

describe('profile restore versus account activation', () => {
  it('restores a worker without activating or unlocking login', async () => {
    const { result } = renderHook(() => useSetWorkerStatus(), { wrapper })
    await result.current.mutateAsync({ workerId: 'worker-1', action: 'restore', reason: 'Return profile' })
    expect(calls).toEqual(['rpc:set_worker_status:{"p_worker_id":"worker-1","p_action":"restore","p_reason":"Return profile"}'])
    expect(calls.some((call) => call.includes('activate'))).toBe(false)
    expect(calls.some((call) => call.startsWith('auth:unlock'))).toBe(false)
  })

  it('activates an approved inactive worker and unlocks login', async () => {
    const { result } = renderHook(() => useSetWorkerStatus(), { wrapper })
    await result.current.mutateAsync({ workerId: 'inactive-1', action: 'activate', reason: 'Return to work' })
    expect(calls).toContain('rpc:set_worker_status:{"p_worker_id":"inactive-1","p_action":"activate","p_reason":"Return to work"}')
    expect(calls).toContain('auth:unlock:inactive-1')
  })

  it('restores an archived client without reactivating login', async () => {
    const { result } = renderHook(() => useAdminSetUserAccess(), { wrapper })
    await result.current.mutateAsync({ id: 'client-1', archived: false })
    expect(calls.some((call) => call.includes('"archived_at":null'))).toBe(true)
    expect(calls.some((call) => call.includes('"is_active":true'))).toBe(false)
    expect(calls.some((call) => call.startsWith('auth:unlock'))).toBe(false)
  })

  it('refuses to activate an archived profile before restore', async () => {
    const { result } = renderHook(() => useAdminSetUserAccess(), { wrapper })
    await expect(result.current.mutateAsync({ id: 'client-1', isActive: true })).rejects.toThrow(
      'Restore the archived profile before activating the account.',
    )
  })

  it('activates a restored inactive account and unlocks login', async () => {
    const { result } = renderHook(() => useAdminSetUserAccess(), { wrapper })
    await result.current.mutateAsync({ id: 'inactive-1', isActive: true })
    expect(calls.some((call) => call.includes('"is_active":true'))).toBe(true)
    expect(calls).toContain('auth:unlock:inactive-1')
  })

  it('does not unlock pending or revoked accounts', async () => {
    const { result } = renderHook(() => useAdminSetUserAccess(), { wrapper })
    await result.current.mutateAsync({ id: 'pending-1', archived: false })
    expect(calls.some((call) => call.startsWith('auth:unlock:pending-1'))).toBe(false)
    calls.length = 0
    await result.current.mutateAsync({ id: 'revoked-1', isActive: true })
    expect(calls.some((call) => call.startsWith('auth:unlock:revoked-1'))).toBe(false)
  })

  it('refuses to approve an archived profile before restore', async () => {
    const { result } = renderHook(() => useAdminSetUserAccess(), { wrapper })
    await expect(result.current.mutateAsync({ id: 'client-1', approvalStatus: 'approved' })).rejects.toThrow(
      'Restore the archived profile before approving or activating the account.',
    )
    expect(calls.some((call) => call.startsWith('auth:unlock'))).toBe(false)
  })
})
