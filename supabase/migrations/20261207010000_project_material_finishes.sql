-- Project Materials & Finishes MVP.
-- Long-term technical memory for products/colors/SKUs/photos on a project.
-- Photos reuse the existing private project-files storage bucket.
-- ADDITIVE. Safe to re-run. Do NOT apply to Production until Carlos reviews.

-- ---------------------------------------------------------------------------
-- 1. Categories (fixed list for MVP — no category admin UI)
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.material_finish_category as enum (
    'paint',
    'cabinets',
    'countertops',
    'tile',
    'grout_caulk',
    'flooring',
    'stain_wood_finish',
    'plumbing_fixtures',
    'lighting_electrical',
    'hardware',
    'exterior_finish',
    'other'
  );
exception
  when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Main records
-- ---------------------------------------------------------------------------
create table if not exists public.project_material_finishes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  category public.material_finish_category not null,
  room_location text not null,
  product_name text,
  manufacturer_brand text,
  color_finish text,
  product_sku_model text,
  supplier text,
  notes text,
  visible_to_client boolean not null default true,
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint project_material_finishes_room_len check (
    char_length(btrim(room_location)) between 1 and 120
  ),
  constraint project_material_finishes_text_len check (
    char_length(coalesce(product_name, '')) <= 200
    and char_length(coalesce(manufacturer_brand, '')) <= 200
    and char_length(coalesce(color_finish, '')) <= 200
    and char_length(coalesce(product_sku_model, '')) <= 200
    and char_length(coalesce(supplier, '')) <= 200
    and char_length(coalesce(notes, '')) <= 4000
  )
);

create index if not exists project_material_finishes_project_idx
  on public.project_material_finishes (project_id, archived_at, created_at desc);

create index if not exists project_material_finishes_client_idx
  on public.project_material_finishes (project_id, visible_to_client)
  where archived_at is null and visible_to_client = true;

drop trigger if exists project_material_finishes_updated_at on public.project_material_finishes;
create trigger project_material_finishes_updated_at
  before update on public.project_material_finishes
  for each row execute function public.set_updated_at();

alter table public.project_material_finishes enable row level security;
revoke all on public.project_material_finishes from anon, authenticated;
grant select, insert, update on public.project_material_finishes to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Photos (child rows; storage lives in project-files)
-- ---------------------------------------------------------------------------
create table if not exists public.project_material_finish_photos (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  material_finish_id uuid not null
    references public.project_material_finishes (id) on delete cascade,
  storage_path text not null,
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint project_material_finish_photos_path_len check (
    char_length(btrim(storage_path)) between 1 and 500
  )
);

create index if not exists project_material_finish_photos_finish_idx
  on public.project_material_finish_photos (material_finish_id, created_at);

alter table public.project_material_finish_photos enable row level security;
revoke all on public.project_material_finish_photos from anon, authenticated;
grant select, insert, delete on public.project_material_finish_photos to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Access helpers (security invoker — use with auth.uid())
-- ---------------------------------------------------------------------------
create or replace function public.can_view_material_finish(p_row public.project_material_finishes)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select public.is_approved_user()
    and p_row.archived_at is null
    and (
      public.has_management_role()
      or (
        public.is_assigned_to_project(p_row.project_id)
        and (
          -- Assigned staff (non-client) see all project records
          exists (
            select 1 from public.profiles p
            where p.id = auth.uid()
              and p.role is distinct from 'client'
          )
          -- Assigned clients only see Client Visible records
          or coalesce(p_row.visible_to_client, false)
        )
      )
    );
$$;

create or replace function public.can_manage_material_finish(p_project_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select public.is_approved_user()
    and (
      public.has_management_role()
      or (
        public.is_assigned_to_project(p_project_id)
        and exists (
          select 1 from public.profiles p
          where p.id = auth.uid()
            and p.role in ('employee', 'project_manager', 'admin')
        )
      )
    );
$$;

-- ---------------------------------------------------------------------------
-- 5. RLS policies
-- ---------------------------------------------------------------------------
drop policy if exists "View project material finishes" on public.project_material_finishes;
create policy "View project material finishes"
  on public.project_material_finishes for select
  to authenticated
  using (public.can_view_material_finish(project_material_finishes));

drop policy if exists "Insert project material finishes" on public.project_material_finishes;
create policy "Insert project material finishes"
  on public.project_material_finishes for insert
  to authenticated
  with check (
    public.can_manage_material_finish(project_id)
    and organization_id = (select organization_id from public.profiles where id = auth.uid())
    and added_by = auth.uid()
  );

drop policy if exists "Update project material finishes" on public.project_material_finishes;
create policy "Update project material finishes"
  on public.project_material_finishes for update
  to authenticated
  using (public.can_manage_material_finish(project_id))
  with check (
    public.can_manage_material_finish(project_id)
    and organization_id = (select organization_id from public.profiles where id = auth.uid())
  );

drop policy if exists "View material finish photos" on public.project_material_finish_photos;
create policy "View material finish photos"
  on public.project_material_finish_photos for select
  to authenticated
  using (
    exists (
      select 1 from public.project_material_finishes f
      where f.id = material_finish_id
        and public.can_view_material_finish(f)
    )
  );

drop policy if exists "Insert material finish photos" on public.project_material_finish_photos;
create policy "Insert material finish photos"
  on public.project_material_finish_photos for insert
  to authenticated
  with check (
    exists (
      select 1 from public.project_material_finishes f
      where f.id = material_finish_id
        and public.can_manage_material_finish(f.project_id)
        and f.organization_id = organization_id
    )
    and uploaded_by = auth.uid()
  );

drop policy if exists "Delete material finish photos" on public.project_material_finish_photos;
create policy "Delete material finish photos"
  on public.project_material_finish_photos for delete
  to authenticated
  using (
    public.has_management_role()
    or uploaded_by = auth.uid()
    or exists (
      select 1 from public.project_material_finishes f
      where f.id = material_finish_id
        and public.can_manage_material_finish(f.project_id)
    )
  );

-- ---------------------------------------------------------------------------
-- Rollback (manual)
-- ---------------------------------------------------------------------------
-- drop policy if exists "Delete material finish photos" on public.project_material_finish_photos;
-- drop policy if exists "Insert material finish photos" on public.project_material_finish_photos;
-- drop policy if exists "View material finish photos" on public.project_material_finish_photos;
-- drop policy if exists "Update project material finishes" on public.project_material_finishes;
-- drop policy if exists "Insert project material finishes" on public.project_material_finishes;
-- drop policy if exists "View project material finishes" on public.project_material_finishes;
-- drop function if exists public.can_manage_material_finish(uuid);
-- drop function if exists public.can_view_material_finish(public.project_material_finishes);
-- drop table if exists public.project_material_finish_photos;
-- drop table if exists public.project_material_finishes;
-- drop type if exists public.material_finish_category;
