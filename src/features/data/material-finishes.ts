import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/features/auth/auth-hooks'
import { PROFILE_DIRECTORY_COLUMNS } from '@/lib/profile-fields'
import { MATERIAL_FINISH_MAX_PHOTOS } from '@/lib/material-finishes'
import { prepareUploadFileAsync, uploadErrorMessage, validateImageUploadFile } from '@/lib/uploads'
import type {
  MaterialFinishCategory,
  ProjectMaterialFinish,
  ProjectMaterialFinishPhoto,
} from '@/types/database'

const FINISH_SELECT = `
  *,
  added_by_profile:profiles!added_by(${PROFILE_DIRECTORY_COLUMNS}),
  photos:project_material_finish_photos(*)
`

function asFinish(row: unknown): ProjectMaterialFinish {
  const finish = row as ProjectMaterialFinish
  const photos = [...(finish.photos ?? [])]
    .filter((photo) => !photo.recovered_at)
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
  return { ...finish, photos }
}

async function uploadMaterialPhoto(profileId: string, projectId: string, finishId: string, photo: File) {
  const validationError = validateImageUploadFile(photo)
  if (validationError) throw new Error(validationError)

  const prepared = await prepareUploadFileAsync(photo)
  const safeName = prepared.displayName.replace(/[^\w.\-()+ ]+/g, '_') || 'photo'
  const photoPath = `${profileId}/${projectId}/materials/${finishId}/${Date.now()}-${crypto.randomUUID()}-${safeName}`

  const { error: uploadError } = await supabase.storage.from('project-files').upload(photoPath, prepared.file, {
    contentType: prepared.contentType,
    upsert: false,
  })
  if (uploadError) throw new Error(uploadErrorMessage(uploadError))
  return photoPath
}

export function useProjectMaterialFinishes(projectId?: string) {
  const { profile } = useAuth()
  return useQuery({
    queryKey: ['project-material-finishes', projectId, profile?.id],
    enabled: Boolean(projectId && profile?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('project_material_finishes')
        .select(FINISH_SELECT)
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('room_location', { ascending: true })
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []).map(asFinish)
    },
  })
}

export function createMaterialFinishPhotoSignedUrl(storagePath: string) {
  return supabase.storage
    .from('project-files')
    .createSignedUrl(storagePath, 60 * 30)
    .then(({ data, error }) => {
      if (error || !data?.signedUrl) throw error ?? new Error('Unable to open photo')
      return data.signedUrl
    })
}

export type MaterialFinishWriteInput = {
  projectId: string
  category: MaterialFinishCategory
  roomLocation: string
  productName?: string | null
  manufacturerBrand?: string | null
  colorFinish?: string | null
  productSkuModel?: string | null
  supplier?: string | null
  notes?: string | null
  visibleToClient?: boolean
  photos?: File[]
}

export function useCreateMaterialFinish() {
  const queryClient = useQueryClient()
  const { profile } = useAuth()

  return useMutation({
    mutationFn: async (input: MaterialFinishWriteInput) => {
      if (!profile?.id || !profile.organization_id) throw new Error('Missing profile')

      const payload = {
        organization_id: profile.organization_id,
        project_id: input.projectId,
        category: input.category,
        room_location: input.roomLocation.trim(),
        product_name: input.productName?.trim() || null,
        manufacturer_brand: input.manufacturerBrand?.trim() || null,
        color_finish: input.colorFinish?.trim() || null,
        product_sku_model: input.productSkuModel?.trim() || null,
        supplier: input.supplier?.trim() || null,
        notes: input.notes?.trim() || null,
        visible_to_client: input.visibleToClient !== false,
        added_by: profile.id,
      }

      const { data, error } = await supabase
        .from('project_material_finishes')
        .insert(payload)
        .select(FINISH_SELECT)
        .single()
      if (error) throw error

      const finish = asFinish(data)
      const files = (input.photos ?? []).slice(0, MATERIAL_FINISH_MAX_PHOTOS)
      const failures: string[] = []

      for (const file of files) {
        try {
          const storagePath = await uploadMaterialPhoto(profile.id, input.projectId, finish.id, file)
          const { error: photoError } = await supabase.from('project_material_finish_photos').insert({
            organization_id: profile.organization_id,
            material_finish_id: finish.id,
            storage_path: storagePath,
            uploaded_by: profile.id,
          })
          if (photoError) {
            await supabase.storage.from('project-files').remove([storagePath])
            failures.push(file.name || 'photo')
          }
        } catch {
          failures.push(file.name || 'photo')
        }
      }

      const { data: refreshed, error: refreshError } = await supabase
        .from('project_material_finishes')
        .select(FINISH_SELECT)
        .eq('id', finish.id)
        .single()
      if (refreshError) throw refreshError

      return {
        ...asFinish(refreshed),
        __photoFailures: failures,
      } as ProjectMaterialFinish & { __photoFailures: string[] }
    },
    onSuccess: (_row, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['project-material-finishes', variables.projectId] })
    },
  })
}

export function useUpdateMaterialFinish() {
  const queryClient = useQueryClient()
  const { profile } = useAuth()

  return useMutation({
    mutationFn: async ({
      id,
      projectId,
      ...fields
    }: {
      id: string
      projectId: string
      category?: MaterialFinishCategory
      roomLocation?: string
      productName?: string | null
      manufacturerBrand?: string | null
      colorFinish?: string | null
      productSkuModel?: string | null
      supplier?: string | null
      notes?: string | null
      visibleToClient?: boolean
      photos?: File[]
    }) => {
      if (!profile?.id || !profile.organization_id) throw new Error('Missing profile')

      const patch: Record<string, unknown> = {}
      if (fields.category) patch.category = fields.category
      if (fields.roomLocation != null) patch.room_location = fields.roomLocation.trim()
      if (fields.productName !== undefined) patch.product_name = fields.productName?.trim() || null
      if (fields.manufacturerBrand !== undefined) {
        patch.manufacturer_brand = fields.manufacturerBrand?.trim() || null
      }
      if (fields.colorFinish !== undefined) patch.color_finish = fields.colorFinish?.trim() || null
      if (fields.productSkuModel !== undefined) {
        patch.product_sku_model = fields.productSkuModel?.trim() || null
      }
      if (fields.supplier !== undefined) patch.supplier = fields.supplier?.trim() || null
      if (fields.notes !== undefined) patch.notes = fields.notes?.trim() || null
      if (fields.visibleToClient !== undefined) patch.visible_to_client = fields.visibleToClient

      if (Object.keys(patch).length > 0) {
        const { error } = await supabase.from('project_material_finishes').update(patch).eq('id', id)
        if (error) throw error
      }

      const failures: string[] = []
      const files = (fields.photos ?? []).slice(0, MATERIAL_FINISH_MAX_PHOTOS)
      for (const file of files) {
        try {
          const storagePath = await uploadMaterialPhoto(profile.id, projectId, id, file)
          const { error: photoError } = await supabase.from('project_material_finish_photos').insert({
            organization_id: profile.organization_id,
            material_finish_id: id,
            storage_path: storagePath,
            uploaded_by: profile.id,
          })
          if (photoError) {
            await supabase.storage.from('project-files').remove([storagePath])
            failures.push(file.name || 'photo')
          }
        } catch {
          failures.push(file.name || 'photo')
        }
      }

      const { data, error } = await supabase
        .from('project_material_finishes')
        .select(FINISH_SELECT)
        .eq('id', id)
        .single()
      if (error) throw error
      return {
        ...asFinish(data),
        __photoFailures: failures,
      } as ProjectMaterialFinish & { __photoFailures: string[] }
    },
    onSuccess: (_row, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['project-material-finishes', variables.projectId] })
    },
  })
}

export function useArchiveMaterialFinish() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, projectId }: { id: string; projectId: string }) => {
      const { error } = await supabase
        .from('project_material_finishes')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
      return { id, projectId }
    },
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: ['project-material-finishes', row.projectId] })
    },
  })
}

export function useDeleteMaterialFinishPhoto() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      photo,
      projectId,
    }: {
      photo: ProjectMaterialFinishPhoto
      projectId: string
    }) => {
      const { error } = await supabase.rpc('recover_record', {
        p_record_type: 'material_finish_photo',
        p_record_id: photo.id,
        p_reason: 'Material photo removed',
      })
      if (error) throw error
      return { projectId }
    },
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: ['project-material-finishes', row.projectId] })
    },
  })
}
