-- TAMAY MANAGEMENT — Universal Recovery Center Development STORAGE validation.
-- DEVELOPMENT ONLY (project ref vxqthqcfdrlzocslgaha).
-- This file does NOT upload, restore, or delete storage objects.
-- Physical storage cannot be proven by rollback SQL.
--
-- Carlos must approve Development validation before any of these steps.
-- Use dedicated disposable files only. Prefix every test object with:
--   recovery-center-validation/
-- Never delete existing Development or Production files.
--
-- REQUIRED ORDER
-- 1. Confirm migrations with scripts/universal-recovery-center-migration-status-readonly.sql
-- 2. Install only after Carlos approves, in this order:
--      20261224010000_recovery_center_phase1.sql
--      20261224020000_universal_recovery_center.sql
--      20261224030000_universal_recovery_center_validation.sql
-- 3. Run this checklist in the Development app / Storage, not Production.
--
-- DISPOSABLE TEST PLAN
-- A. Upload a test PDF under recovery-center-validation/{admin-or-worker-id}/sample.pdf
-- B. Register it as a saved document business record.
-- C. Remove the document through Recovery Center.
-- D. Confirm the Storage object still exists.
-- E. Confirm the document is absent from normal active views.
-- F. Confirm an employee / client / unauthenticated user cannot open the signed URL or object.
-- G. Confirm authorized Recovery Center preview opens the file.
-- H. Restore the document and confirm the original file opens.
-- I. Remove it again.
-- J. Permanently delete the eligible test document.
-- K. Confirm the unshared test file is removed from Storage.
-- L. Repeat with a shared path referenced by a second saved record and confirm the shared file remains.
-- M. Upload a second file, fail the document insert, and confirm only that unsaved temporary object can be cleaned up.
-- N. Replace a certification proof with a second disposable file and confirm the previous proof remains in Storage
--    and appears in Recovery Center as historical evidence. The new file is the active certification proof.
-- O. Attempt a direct Storage delete of a saved recovered file and confirm it fails.
-- P. Clean up only objects whose path starts with recovery-center-validation/.
--
-- FAILURE / PARTIAL FAILURE
-- If Storage delete fails during eligible permanent deletion, the registry row must stay recoverable
-- or the operation must report the failure. Do not mark unrelated files deleted.
-- If preview works but restore fails, leave the test record in Recovery Center and do not delete the file.
--
-- This script only lists leftover disposable paths. It does not delete them.

select bucket_id, name, created_at
from storage.objects
where name like 'recovery-center-validation/%'
order by created_at desc;

select 'Storage validation is a live Development checklist. Rollback SQL is not proof of physical storage operations.' as status;
