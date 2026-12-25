# Universal Recovery Center integration standard

Recovery Center is one administrative feature for the whole Tamay Management System. Payment recovery remains the first working integration. Do not create a second Recovery Center.

## Register a record

When a supported saved business record is recoverably removed, keep the original row and write one `recovery_registry` entry through a module-specific handler:

- organization, original record id, explicit `record_type`, source module, department
- project when applicable, display title, original location
- removal action, actor, timestamp, reason
- recovery status and protection classification
- restoration and permanent-deletion audit fields

The unique key `(organization_id, record_type, original_record_id)` makes registration idempotent. Clients never write this table and never receive a generic table update/delete API.

## Recoverable removal

1. Keep the original row, attachments, ownership, visibility, and relationships.
2. Hide the record from active application views.
3. Register the removal.
4. Record actor, timestamp, and reason when required.
5. Reuse the existing module audit (`project_payment_audit`, `activity_log`).

Do not physically delete storage objects during recoverable removal. Do not send ordinary edits, status changes, drafts, notifications, or cache cleanup into Recovery Center.

Failed temporary uploads that never became saved business records may still be cleaned up.

## Supported current modules

- Financial: project payments and receipts (void / restore; protected)
- Documents, project photos, client uploads
- Certifications and proof files, including previous proofs after replacement
- Materials & Finishes records and photos
- Projects, employees, subcontractors, clients (existing archive / restore)
- Work schedule entries
- Work order files
- Custom subcontractor requirements
- Nearby Finder saved places

Work Hub is not a current module. Work Orders replaced that publishing workflow in this repository. Daily closeout, attendance, timesheets, Stripe payment history, company updates, and project notes currently have no user-facing remove action; they stay protected historical records.

## Restore

Restore the same original id. Check archived parents, conflicting active records, duplicate payments, and inactive owners. Do not silently overwrite.

Profile restore recovers the archived profile and related documentation. It does not grant login. Account reactivation is a separate Workforce / admin activation that reuses `manage-auth-access`.

Restoring a previous certification proof does not make that file the active certification proof.

Financial restore remains admin-only and keeps Phase 1 duplicate / Stripe safeguards.

## Permanent deletion

Eligible standard records only, after authorization, eligibility checks, related-file checks, and explicit confirmation. Never empty all. Never auto-delete. Never permanently delete protected financial, contract, payroll, attendance, certification, or historical profile/project records. Shared storage objects stay in place while another record still references them. Minimal audit metadata remains after deletion.

## Permissions

- Employees, subcontractors, and clients: no Recovery Center. Their authorized remove actions register records automatically.
- Project managers: view Recovery Center when page access allows. Restore / permanent delete require admin-granted Recovery Administrator flags.
- Admin: full Recovery Center access, including Recovery Administrator assignment. No new employment role.

Recovery Center access does not grant payroll, bank, tax, or unrelated protected records.

## Future modules

Extra Charges, Credits and Adjustments, Change Orders, Issues & Solutions, Quality Control, Warranty and Service Requests, and Technician Education must reuse this registry, recoverable removal, restore rules, protection classification, and audit events. Do not start those features until they are separately approved.

## Module coverage

Database validation is pending. Vitest is not proof of live database or Storage behavior. Project hard-delete is refused when saved child records or protected financial history exist; those records must go through Recovery Center.

| Module | Integration status | Removal behavior | Attachment preservation | Restore support | Permanent delete eligibility | Remaining limitations |
| --- | --- | --- | --- | --- | --- | --- |
| Project payments | Implemented, validation pending | Void, keep original row | Proof retained | Admin restore with duplicate / Stripe checks | Protected | Live SQL not executed yet |
| Receipts / payment proofs | Implemented, validation pending | Void, keep original row | Proof retained | Admin restore | Protected | Live SQL not executed yet |
| Project documents | Implemented, validation pending | Soft recover via `recover_record` | File kept | Restore original id | Eligible if standard | Live SQL / Storage pending |
| Project photos | Implemented, validation pending | Same document recovery | File kept | Restore original id | Eligible if standard | Live SQL / Storage pending |
| Materials & Finishes | Implemented, validation pending | Archive record / recover photo | Photos kept | Restore archive / photo | Eligible if standard | Live SQL pending |
| Work schedule | Implemented, validation pending | Soft recover on cancel | Not applicable | Restore original entry | Eligible | Live SQL pending |
| Daily closeout / next-workday prep | Protected alternative workflow | No user-facing remove | Historical records stay | Not applicable | Protected | No destructive remove path exists |
| Employees / clients / subcontractors | Implemented, validation pending | Existing archive | Related files stay | Restore unarchives only; activation is separate | Protected | Login unlock stays on explicit activation |
| Certifications / licenses | Implemented, validation pending | `remove_certification` recovers; replacement preserves previous proof | Proof kept, including previous versions | Restore original id; previous proof stays inactive | Protected | Live SQL / Storage pending |
| Work orders | Protected alternative workflow | Work order itself has no delete | Files recovered | Files restore | Files eligible | Work order record is status-based |
| Work order files / photos | Implemented, validation pending | Soft recover | File kept | Restore original id | Eligible | Live SQL pending |
| Client profiles / uploads | Implemented, validation pending | Archive profile; recover client files | Files kept | Restore without auto-activating | Profiles protected; standard files eligible | Live SQL pending |
| Company Updates | Protected alternative workflow | No user-facing remove | Historical | Not applicable | Protected | No delete action in current UI |
| Project Updates | Protected alternative workflow | No user-facing remove | Historical | Not applicable | Protected | Notes remain historical |
| Nearby Finder saved places | Implemented, validation pending | Existing archive | Not applicable | Restore archive | Eligible | Live SQL pending |
| Work Hub | Not present | Replaced in this repository by Work Orders | — | — | — | Do not rebuild |
| Timesheets / attendance | Protected alternative workflow | No user-facing remove | Historical | Not applicable | Protected | Payroll/attendance history stays protected |
| Stripe Payment History | Protected alternative workflow | Stripe records are not locally voided | External | Not locally restored | Protected | Local accounting void stays separate from Stripe refunds |
| Drafts / notifications / cache | No applicable removal action | Temporary cleanup | Not retained | Not applicable | Not applicable | Intentionally excluded |
| Extra Charges, Credits, Change Orders, Issues, QC, Warranty, Technician Education | Not present | Future modules | — | — | — | Do not start until separately approved |

## Release

Apply, only after Carlos approves Development validation, in this order:

1. `20261224010000_recovery_center_phase1.sql`
2. `20261224020000_universal_recovery_center.sql`
3. `20261224030000_universal_recovery_center_validation.sql`

Verify current status first with `scripts/universal-recovery-center-migration-status-readonly.sql`. Do not reapply a migration that is already present. Do not apply Production migrations until Carlos approves.
