import { describe, expect, it } from 'vitest'
import sql from '../../supabase/migrations/20261207010000_project_material_finishes.sql?raw'
import staffSource from '../features/projects/material-finishes-section.tsx?raw'
import clientSource from '../features/client/material-finishes.tsx?raw'
import projectDetailSource from '../pages/project-detail.tsx?raw'
import clientProjectSource from '../pages/client-project-detail.tsx?raw'
import dataSource from '../features/data/material-finishes.ts?raw'

describe('project material finishes migration + wiring', () => {
  it('creates additive tables with client visibility default ON', () => {
    expect(sql).toContain('create table if not exists public.project_material_finishes')
    expect(sql).toContain('create table if not exists public.project_material_finish_photos')
    expect(sql).toContain('visible_to_client boolean not null default true')
    expect(sql).toContain('material_finish_category')
    expect(sql).toContain("'paint'")
    expect(sql).toContain("'grout_caulk'")
    expect(sql).toContain('archived_at')
  })

  it('enforces client visibility in can_view_material_finish', () => {
    expect(sql).toContain('can_view_material_finish')
    expect(sql).toContain("p.role is distinct from 'client'")
    expect(sql).toContain('coalesce(p_row.visible_to_client, false)')
    expect(sql).toContain('can_manage_material_finish')
  })

  it('stores photos as child rows (project-files bucket reused in app layer)', () => {
    expect(sql).toContain('project_material_finish_photos')
    expect(sql).toContain('storage_path text not null')
    expect(dataSource).toContain("from('project-files')")
    expect(dataSource).toContain('materials/')
  })

  it('wires Materials & Finishes into Project Detail and Client Portal', () => {
    expect(projectDetailSource).toContain('ProjectMaterialFinishesSection')
    expect(clientProjectSource).toContain('ClientMaterialFinishes')
    expect(staffSource).toContain('+ Add Material / Finish')
    expect(staffSource).toContain('Client Visible')
    expect(clientSource).toContain('Your Home — Materials')
    expect(clientSource).toContain('row.visible_to_client')
  })
})
