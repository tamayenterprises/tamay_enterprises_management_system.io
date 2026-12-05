import { describe, expect, it } from 'vitest'
import source from './closeout-photo-picker.tsx?raw'
import formSource from './closeout-form.tsx?raw'
import projectsSource from '../data/projects.ts?raw'

describe('closeout multiple photos', () => {
  it('allows multi-select and add-more with a soft cap, not a hard 1 or 3 limit', () => {
    expect(source).toContain('CLOSEOUT_MAX_PHOTOS = 20')
    expect(source).toContain('multiple')
    expect(source).toContain('Add more photos')
    expect(source).toContain('Add photos')
    expect(source).not.toMatch(/MAX_PHOTOS\s*=\s*1\b/)
    expect(source).not.toMatch(/MAX_PHOTOS\s*=\s*3\b/)
  })

  it('Daily Project Closeout form uses the multi photo picker', () => {
    expect(formSource).toContain('CloseoutPhotoPicker')
    expect(formSource).toContain('photos: photoFiles')
    expect(formSource).not.toContain('multiple={false}')
  })

  it('project update creator uploads extra photos as reply notes on the same thread', () => {
    expect(projectsSource).toContain('photos?: File[]')
    expect(projectsSource).toContain('parent_id: note.id')
    expect(projectsSource).toContain('uploadedPaths')
    expect(projectsSource).toContain('failedNames')
  })
})
