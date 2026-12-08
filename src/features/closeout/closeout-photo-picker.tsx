import { useEffect, useMemo } from 'react'
import { X } from 'lucide-react'
import { FilePickerButton } from '@/components/ui/file-picker-button'
import { resolvedImageUploadAccept } from '@/lib/uploads'

/** Soft cap matching other multi-photo pickers; not a business requirement of exactly 3. */
export const CLOSEOUT_MAX_PHOTOS = 20

/** Multiple Daily Project Update photos with thumbnails, remove, and add-more. */
export function CloseoutPhotoPicker({
  photos,
  onChange,
  disabled,
  helpText = 'Add several project photos. Uses the existing Project Updates photo system.',
}: {
  photos: File[]
  onChange: (photos: File[]) => void
  disabled?: boolean
  helpText?: string
}) {
  const previews = useMemo(() => photos.map((photo) => URL.createObjectURL(photo)), [photos])
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews])

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Photos</p>
      <p className="text-xs text-muted-foreground">{helpText}</p>
      {photos.length > 0 ? (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((photo, index) => (
            <li
              key={`${photo.name}-${photo.size}-${photo.lastModified}-${index}`}
              className="relative aspect-square overflow-hidden rounded-md border border-border bg-muted"
            >
              <img src={previews[index]} alt={photo.name} className="h-full w-full object-cover" />
              {!disabled ? (
                <button
                  type="button"
                  className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-background/90 shadow"
                  aria-label={`Remove ${photo.name}`}
                  onClick={() => onChange(photos.filter((_, i) => i !== index))}
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <FilePickerButton
        accept={resolvedImageUploadAccept()}
        label={photos.length > 0 ? 'Add more photos' : 'Add photos'}
        size="sm"
        variant="outline"
        multiple
        disabled={disabled || photos.length >= CLOSEOUT_MAX_PHOTOS}
        selectedFiles={photos}
        onFiles={(selected) => onChange(selected.slice(0, CLOSEOUT_MAX_PHOTOS))}
      />
      {photos.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          {photos.length} photo{photos.length === 1 ? '' : 's'} selected
          {photos.length >= CLOSEOUT_MAX_PHOTOS ? ` · max ${CLOSEOUT_MAX_PHOTOS}` : ''}
        </p>
      ) : null}
    </div>
  )
}
