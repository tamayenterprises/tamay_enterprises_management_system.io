-- TAMAY MANAGEMENT — Materials & Finishes install check (READ-ONLY).
-- Confirms 20261207010000_project_material_finishes.sql.
-- Run the WHOLE file with nothing selected.

with checks as (
  select 1 as n, 'project_material_finishes table exists' as check_name,
    exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = 'project_material_finishes'
    ) as ok
  union all select 2, 'project_material_finish_photos table exists',
    exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = 'project_material_finish_photos'
    )
  union all select 3, 'visible_to_client column exists',
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'project_material_finishes'
        and column_name = 'visible_to_client'
    )
  union all select 4, 'material_finish_category enum exists',
    exists (
      select 1 from pg_type t
      join pg_namespace n on n.oid = t.typnamespace
      where n.nspname = 'public' and t.typname = 'material_finish_category'
    )
  union all select 5, 'can_view_material_finish helper exists',
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'can_view_material_finish'
    )
  union all select 6, 'can_manage_material_finish helper exists',
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'can_manage_material_finish'
    )
  union all select 7, 'view policy enforces client visibility helper',
    exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'project_material_finishes'
        and policyname = 'View project material finishes'
        and coalesce(qual, '') ilike '%can_view_material_finish%'
    )
  union all select 8, 'RLS enabled on project_material_finishes',
    exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = 'project_material_finishes'
        and c.relrowsecurity
    )
)
select 0 as n, format('SUMMARY: %s of %s checks pass', count(*) filter (where ok), count(*)) as check_name,
  case when bool_and(ok) then 'PASS' else 'FAIL' end as result
from checks
union all
select n, check_name, case when ok then 'PASS' else 'FAIL' end from checks
order by n;
