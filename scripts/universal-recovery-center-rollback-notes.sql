-- TAMAY MANAGEMENT — Universal Recovery Center rollback notes.
-- Do NOT run against Production unless Carlos explicitly approves rollback.
-- This file is documentation plus optional local rollback. It does not restore deleted files.

-- Local rollback order:
-- 1. Restore previous function bodies from 20261224020000 / 20261224010000 if needed:
--    set_certification_proof, restore_recovery_record, prevent_direct_recoverable_delete,
--    admin_hard_delete_project, document_protection, storage delete policies.
-- 2. Drop follow-up trigger profiles_restore_does_not_reactivate.
-- 3. Drop universal triggers:
--    documents_prevent_direct_delete, certifications_prevent_direct_delete,
--    work_order_files_prevent_direct_delete, material_finish_photos_prevent_direct_delete,
--    work_schedule_entries_prevent_direct_delete, subcontractor_requirements_prevent_direct_delete,
--    projects_recovery_archive, profiles_recovery_archive, material_finishes_recovery_archive,
--    nearby_recovery_archive, project_receipts_recovery_void, profiles_enforce_recovery_admin_flags.
-- 4. Drop restrictive hide-recovered policies.
-- 5. Leave recovered_at columns in place unless a full local reset is approved.
-- 6. Do not drop recovery_registry; Phase 1 payment recovery depends on it.
-- 7. Do not change payment amounts, Stripe records, or Production storage.

select 'Universal Recovery Center rollback notes only. No schema was changed.' as status;
