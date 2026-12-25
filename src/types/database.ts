export type UserRole = 'admin' | 'project_manager' | 'employee' | 'subcontractor' | 'client'
export type ApprovalStatus = 'pending' | 'approved' | 'rejected'
export type ProjectStatus = 'not_started' | 'in_progress' | 'waiting' | 'completed'
export type ProjectPriority = 'low' | 'medium' | 'high' | 'urgent'
export type CertificationStatus = 'valid' | 'expiring_soon' | 'expired' | 'missing'
export type WorkforceStatus =
  | 'active'
  | 'on_site'
  | 'traveling_to_site'
  | 'on_break'
  | 'completed_for_day'
  | 'off_site'
  | 'inactive'
export type DocumentCategory =
  | 'certification'
  | 'license'
  | 'insurance'
  | 'contract'
  | 'identification'
  | 'work_photo'
  | 'project_file'
  | 'company'
  | 'miscellaneous'
export type AssignmentAction = 'assigned' | 'removed' | 'reassigned'

export interface RoleOption {
  id: UserRole
  label: string
  description: string | null
  sort_order: number
  created_at: string
}

export interface Organization {
  id: string
  name: string
  slug: string
  settings: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface Profile {
  id: string
  organization_id: string | null
  email: string
  first_name: string
  last_name: string
  phone: string | null
  role: UserRole
  approval_status: ApprovalStatus
  is_active: boolean
  avatar_url: string | null
  position: string | null
  hire_date: string | null
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  internal_notes: string | null
  company_name: string | null
  trade_specialization: string | null
  insurance_info: string | null
  license_info: string | null
  archived_at: string | null
  /** Project manager page allowlist. Null = default PM pages. Ignored for other roles. */
  granted_pages?: string[] | null
  recovery_can_restore?: boolean
  recovery_can_permanent_delete?: boolean
  created_at: string
  updated_at: string
}

/** Profile columns any approved user can read directly (embeds, joins). Private fields come from `list_profiles`. */
export type DirectoryProfile = Pick<
  Profile,
  | 'id'
  | 'organization_id'
  | 'first_name'
  | 'last_name'
  | 'role'
  | 'approval_status'
  | 'is_active'
  | 'avatar_url'
  | 'position'
  | 'company_name'
  | 'trade_specialization'
  | 'archived_at'
  | 'created_at'
  | 'updated_at'
>

export type LocationVerificationStatus = 'unverified' | 'needs_verification' | 'verified'
export type AttendanceWorkflowStatus = 'working' | 'on_break' | 'completed'
export type AttendanceActionType = 'WORK_STARTED' | 'BREAK_STARTED' | 'BREAK_ENDED' | 'WORK_ENDED'
export type AttendanceValidationResult =
  | 'approved'
  | 'rejected_outside_geofence'
  | 'rejected_poor_accuracy'
  | 'rejected_location_unavailable'
  | 'rejected_project_unverified'
  | 'rejected_not_assigned'
  | 'rejected_invalid_transition'
  | 'rejected_duplicate'
  | 'rejected_other'
  | 'rejected_project_closeout_required'

export interface DailyProjectCloseout {
  id: string
  organization_id: string
  project_id: string
  work_date: string
  responsible_profile_id: string | null
  work_completed: string | null
  next_workday_plan: string | null
  materials_needed: string | null
  no_materials_needed: boolean
  tools_needed: string | null
  no_tools_needed: boolean
  issues_notes: string | null
  no_issues: boolean
  project_note_id: string | null
  /** Staff-only Next Workday Prep project_notes row; never client-visible. */
  internal_project_note_id?: string | null
  completed_at: string | null
  completed_by: string | null
  override_at: string | null
  override_by: string | null
  override_reason: string | null
  created_at: string
  updated_at: string
  project?: Pick<Project, 'id' | 'name'> | null
  responsible?: DirectoryProfile | null
  override_approver?: DirectoryProfile | null
}

/** Fixed MVP categories for Project Materials & Finishes. */
export type MaterialFinishCategory =
  | 'paint'
  | 'cabinets'
  | 'countertops'
  | 'tile'
  | 'grout_caulk'
  | 'flooring'
  | 'stain_wood_finish'
  | 'plumbing_fixtures'
  | 'lighting_electrical'
  | 'hardware'
  | 'exterior_finish'
  | 'other'

export interface ProjectMaterialFinishPhoto {
  id: string
  organization_id: string
  material_finish_id: string
  storage_path: string
  uploaded_by: string | null
  recovered_at?: string | null
  recovered_by?: string | null
  recovery_reason?: string | null
  created_at: string
}

export interface ProjectMaterialFinish {
  id: string
  organization_id: string
  project_id: string
  category: MaterialFinishCategory
  room_location: string
  product_name: string | null
  manufacturer_brand: string | null
  color_finish: string | null
  product_sku_model: string | null
  supplier: string | null
  notes: string | null
  visible_to_client: boolean
  added_by: string | null
  created_at: string
  updated_at: string
  archived_at: string | null
  added_by_profile?: DirectoryProfile | null
  photos?: ProjectMaterialFinishPhoto[]
}
export type ExceptionRequestStatus =
  | 'pending'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'resolved'

export interface Project {
  id: string
  organization_id: string
  name: string
  description: string | null
  location: string | null
  job_site_address: string | null
  latitude: number | null
  longitude: number | null
  geofence_radius_meters: number
  location_verification_status: LocationVerificationStatus
  location_verified_at: string | null
  location_verified_by: string | null
  status: ProjectStatus
  priority: ProjectPriority
  start_date: string | null
  deadline: string | null
  warranty_ends_on: string | null
  original_project_total?: number | string | null
  current_project_total?: number | string | null
  project_total_updated_at?: string | null
  project_total_updated_by?: string | null
  /** Management-chosen cover image (documents.id on this project). Null / missing = automatic. */
  cover_photo_document_id?: string | null
  created_by: string | null
  archived_at: string | null
  created_at: string
  updated_at: string
}

export type ProjectPaymentStatus = 'due' | 'partial' | 'paid' | 'void'
export type ProjectPaymentMethod = 'check' | 'stripe' | 'other'
export type ProjectPaymentStageKey =
  | 'initial'
  | 'progress'
  | 'second_progress'
  | 'final'
  | 'other'

export interface ProjectPayment {
  id: string
  organization_id: string
  project_id: string
  label: string
  stage_key: ProjectPaymentStageKey
  expected_percent: number | string | null
  expected_amount: number | string
  actual_amount: number | string
  status: ProjectPaymentStatus
  method: ProjectPaymentMethod | null
  received_on: string | null
  check_reference: string | null
  proof_storage_path: string | null
  proof_mime_type: string | null
  proof_file_name: string | null
  notes: string | null
  stripe_payment_link_url: string | null
  stripe_payment_link_active: boolean
  sort_order: number
  created_by: string | null
  updated_by: string | null
  voided_at: string | null
  voided_by: string | null
  void_reason?: string | null
  created_at: string
  updated_at: string
}

export interface ProjectReceipt {
  id: string
  organization_id: string
  project_id: string
  receipt_number: string | null
  amount: number | string
  received_on: string
  proof_storage_path: string | null
  proof_mime_type: string | null
  proof_file_name: string | null
  notes: string | null
  status: 'active' | 'void'
  created_by: string | null
  updated_by: string | null
  voided_at: string | null
  voided_by: string | null
  created_at: string
  updated_at: string
  uploader?: DirectoryProfile | null
}

export interface RecoveryRegistryRow {
  id: string
  organization_id: string
  project_id: string | null
  original_record_id: string
  record_type: string
  original_module: string
  removal_action: string
  removed_by: string | null
  removed_at: string | null
  removal_reason: string | null
  recovery_status: string
  protection_classification: string
  previous_status: string | null
  previous_amount: number | string | null
  previous_received_on: string | null
  restored_by: string | null
  restored_at: string | null
  restoration_note: string | null
  metadata: Record<string, unknown>
  department?: string | null
  display_title?: string | null
  original_location?: string | null
  permanently_deleted_by?: string | null
  permanently_deleted_at?: string | null
  permanent_delete_reason?: string | null
  created_at: string
  updated_at: string
}

export interface ProjectFinancialAudit {
  id: string
  organization_id: string
  project_id: string
  payment_id: string | null
  receipt_id: string | null
  entity_type: 'payment' | 'receipt' | 'project_total'
  field_name: string
  old_value: string | null
  new_value: string | null
  changed_by: string | null
  changed_at: string
}

export type PaymentStatus = 'pending' | 'paid' | 'expired' | 'canceled'
export type PaymentMethod = 'stripe' | 'manual'

export interface Payment {
  id: string
  organization_id: string
  project_id: string
  recipient_id: string
  created_by: string
  payer_email: string | null
  amount_cents: number
  currency: string
  description: string
  status: PaymentStatus
  method?: PaymentMethod
  stripe_payment_link_id: string | null
  payment_link_url: string | null
  stripe_checkout_session_id: string | null
  paid_at: string | null
  expires_at: string | null
  created_at: string
  updated_at: string
  project?: Project | null
  recipient?: DirectoryProfile | null
}

export interface ProjectAssignment {
  id: string
  project_id: string
  profile_id: string
  assigned_by: string | null
  assigned_at: string
  removed_at: string | null
  is_active: boolean
  /** Canonical project contact; optional until the Primary Client migration is applied. */
  is_primary_client?: boolean
  /** Subcontractor work order progress (employees ignore it). */
  work_status?: AssignmentWorkStatus
  work_scope?: string | null
  started_at?: string | null
  completed_at?: string | null
  completion_note?: string | null
  profile?: DirectoryProfile
  project?: Project
}

export interface AssignmentHistory {
  id: string
  project_id: string
  profile_id: string
  action: AssignmentAction
  performed_by: string | null
  notes: string | null
  created_at: string
}

export interface ProjectNote {
  id: string
  project_id: string
  author_id: string | null
  parent_id: string | null
  content: string | null
  photo_path: string | null
  requires_attention?: boolean
  visible_to_client?: boolean
  created_at: string
  updated_at: string
  author?: DirectoryProfile
}

export type ProjectRequestStatus = 'pending' | 'under_review' | 'approved' | 'declined' | 'converted'

export interface ProjectRequest {
  id: string
  organization_id: string
  client_id: string
  title: string
  description: string | null
  location: string | null
  preferred_start_date: string | null
  status: ProjectRequestStatus
  converted_project_id: string | null
  admin_notes: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
  client?: DirectoryProfile
  converted_project?: Project | null
  files?: ProjectRequestFile[]
}

export interface ProjectRequestFile {
  id: string
  organization_id: string
  request_id: string
  uploaded_by: string
  name: string
  file_kind: 'document' | 'photo'
  storage_path: string
  mime_type: string | null
  file_size: number | null
  created_at: string
}

export interface Certification {
  id: string
  organization_id: string
  profile_id: string
  name: string
  certification_type: string
  issue_date: string | null
  expiration_date: string | null
  status: CertificationStatus
  document_url: string | null
  notes: string | null
  created_by?: string | null
  recovered_at?: string | null
  recovered_by?: string | null
  recovery_reason?: string | null
  created_at: string
  updated_at: string
  profile?: DirectoryProfile
}

export type DocumentDeleteRequestStatus = 'pending' | 'approved' | 'denied'

export interface DocumentDeleteRequest {
  id: string
  organization_id: string
  document_id: string | null
  certification_id?: string | null
  document_name: string
  requested_by: string
  reason: string
  status: DocumentDeleteRequestStatus
  reviewed_by: string | null
  reviewed_at: string | null
  review_note: string | null
  created_at: string
}

export interface DocumentRecord {
  id: string
  organization_id: string
  owner_id: string | null
  project_id: string | null
  uploaded_by: string | null
  name: string
  category: DocumentCategory
  /** Optional photo/document type label (Progress, Agreement, etc.). */
  kind_label?: string | null
  storage_path: string
  mime_type: string | null
  file_size: number | null
  /** Project documents only: assigned workers can view it when true. Photos ignore it. */
  team_visible?: boolean
  /** Subcontractor requirement this file was submitted for. */
  requirement_key?: SubcontractorRequirementKey | null
  requirement_id?: string | null
  review_status?: SubcontractorReviewStatus | null
  review_note?: string | null
  reviewed_by?: string | null
  reviewed_at?: string | null
  expires_on?: string | null
  /** 'subcontractors' marks a Tamay resource shared with every subcontractor. */
  audience?: 'subcontractors' | null
  recovered_at?: string | null
  recovered_by?: string | null
  recovery_reason?: string | null
  created_at: string
  updated_at: string
  owner?: DirectoryProfile
  uploader?: DirectoryProfile
  project?: Project
}

export type SubcontractorRequirementKey =
  | 'w9'
  | 'business_info'
  | 'subcontractor_agreement'
  | 'general_liability'
  | 'workers_comp'
  | 'trade_license'
  | 'osha_safety'
  | 'commercial_auto'
  | 'payment_ach'
  | 'other'

export type SubcontractorReviewStatus = 'submitted' | 'approved' | 'rejected'
export type SubcontractorRequirementStatus = 'missing' | 'submitted' | 'approved' | 'rejected' | 'expired'
export type SubcontractorReadinessStatus = 'setup_required' | 'pending_review' | 'ready' | 'action_required'
/** Legacy per-assignment progress (subcontractor MVP v1). New work goes through work_orders. */
export type AssignmentWorkStatus = 'assigned' | 'in_progress' | 'completed'

export type WorkOrderStatus = 'offered' | 'assigned' | 'accepted' | 'in_progress' | 'work_completed' | 'closed'

/** A subcontractor's specific assignment on a Tamay project. No subcontractor while Offered. */
export interface WorkOrderRecord {
  id: string
  work_order_number: number
  organization_id: string
  project_id: string
  subcontractor_id: string | null
  insurance_required: boolean
  certificate_holder: string | null
  accepted_by: string | null
  acceptance_statement: string | null
  trade: string | null
  title: string
  scope_of_work: string | null
  measurements_and_specs: string | null
  important_requirements: string | null
  agreed_price: number | string | null
  start_date: string | null
  target_completion_date: string | null
  payment_notes: string | null
  warranty_applies: boolean
  warranty_notes: string | null
  status: WorkOrderStatus
  accepted_at: string | null
  started_at: string | null
  completed_at: string | null
  closed_at: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
  subcontractor?: DirectoryProfile | null
}

export interface WorkOrderUpdateRecord {
  id: string
  work_order_id: string
  organization_id: string
  author_id: string | null
  completed_today: string | null
  next_steps: string | null
  issue_question: string | null
  created_at: string
  author?: DirectoryProfile | null
}

export interface WorkOrderFileRecord {
  id: string
  work_order_id: string
  update_id: string | null
  organization_id: string
  uploaded_by: string | null
  kind: 'reference' | 'update_photo' | 'subcontractor_document'
  category: WorkOrderDocumentCategory | null
  review_status: 'submitted' | 'approved' | 'rejected' | null
  review_note: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  name: string
  storage_path: string
  mime_type: string | null
  file_size: number | null
  created_at: string
}

export type WorkOrderDocumentCategory = 'contract' | 'proposal' | 'plans' | 'photo' | 'insurance' | 'permit' | 'receipt' | 'other'

export type WorkOrderOfferStatus = 'pending' | 'accepted' | 'declined' | 'closed'

export interface WorkOrderOfferRecord {
  id: string
  work_order_id: string
  organization_id: string
  subcontractor_id: string
  status: WorkOrderOfferStatus
  decline_reason: string | null
  responded_at: string | null
  created_by: string | null
  created_at: string
  subcontractor?: DirectoryProfile | null
}

export interface WorkOrderProjectSummary {
  work_order_id: string
  project_id: string
  project_name: string
  job_address: string | null
}

export interface SubcontractorRequirementItem {
  requirement_key: SubcontractorRequirementKey
  requirement_id: string | null
  label: string
  required: boolean
  needs_expiration: boolean
  expiration_optional: boolean
  counts_toward_ready: boolean
  sort_order: number
  status: SubcontractorRequirementStatus
  document_id: string | null
  document_name: string | null
  kind_label: string | null
  submitted_at: string | null
  expires_on: string | null
  review_note: string | null
  reviewed_at: string | null
}

export interface SubcontractorReadiness {
  profile_id: string
  status: SubcontractorReadinessStatus
  required_count: number
  approved_count: number
  missing_labels: string[]
  attention_labels: string[]
  pending_labels: string[]
  /** Null when the viewer may not see payment information (Project Managers). */
  payment_status: SubcontractorRequirementStatus | null
}

export interface SubcontractorRequirementRow {
  id: string
  organization_id: string
  profile_id: string
  requirement_key: SubcontractorRequirementKey
  custom_label: string | null
  required: boolean
  needs_expiration: boolean
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string
}

export interface SubcontractorCompanyProfile {
  profile_id: string
  organization_id: string
  business_address: string | null
  updated_by: string | null
  updated_at: string
}

export type ProjectActivityType =
  | 'COMMENT_CREATED'
  | 'COMMENT_REPLIED'
  | 'USER_MENTIONED'
  | 'PHOTO_UPLOADED'
  | 'FILE_UPLOADED'
  | 'PROJECT_STATUS_CHANGED'
  | 'USER_ASSIGNED_TO_PROJECT'
  | 'USER_REMOVED_FROM_PROJECT'
  | 'ATTENDANCE_STARTED'
  | 'BREAK_STARTED'
  | 'BREAK_ENDED'
  | 'ATTENDANCE_ENDED'
  | 'ATTENDANCE_REJECTED'
  | 'ATTENDANCE_EXCEPTION_SUBMITTED'
  | 'ATTENDANCE_CORRECTED'
  | 'ATTENTION_REQUESTED'
  | 'ATTENTION_REVIEWED'
  | 'ATTENTION_RESOLVED'
  | 'COMPANY_UPDATE_CREATED'
  | 'COMPANY_UPDATE_REPLIED'
  | 'COMPANY_UPDATE_MENTIONED'
  | 'GENERAL'

export type NotificationRelevance =
  | 'requires_attention'
  | 'mentioned'
  | 'reply_to_you'
  | 'reply_to_your_update'
  | 'assigned_project'
  | 'you_are_assigned'
  | 'company_update'
  | 'general'
  | 'not_involved'

export type CompanyUpdateAudience =
  | 'all_internal'
  | 'employees'
  | 'management'
  | 'project_managers'
  | 'selected_users'

export interface CompanyUpdate {
  id: string
  organization_id: string
  author_id: string | null
  parent_id: string | null
  content: string | null
  photo_path: string | null
  audience_type: CompanyUpdateAudience
  replies_enabled: boolean
  requires_attention: boolean
  notify_project_team: boolean
  created_at: string
  updated_at: string
  author?: DirectoryProfile | null
  project_refs?: Array<{ project_id: string; project?: Project | null }>
}

export type AttentionReviewStatus = 'none' | 'new' | 'reviewed' | 'resolved'

export interface Notification {
  id: string
  organization_id: string
  recipient_id: string
  actor_id?: string | null
  project_id?: string | null
  activity_id?: string | null
  activity_type?: ProjectActivityType | null
  entity_type?: string | null
  entity_id?: string | null
  parent_entity_id?: string | null
  relevance?: NotificationRelevance | null
  priority?: number
  title: string
  message: string
  preview_text?: string | null
  link: string | null
  destination_route?: string | null
  is_read: boolean
  read_at?: string | null
  review_status?: AttentionReviewStatus
  thumbnail_path?: string | null
  metadata?: Record<string, unknown>
  created_at: string
  updated_at?: string
  actor?: DirectoryProfile | null
  project?: Project | null
}

export interface ProjectActivityEvent {
  id: string
  organization_id: string
  project_id: string | null
  actor_id: string | null
  activity_type: ProjectActivityType
  entity_type: string | null
  entity_id: string | null
  parent_entity_id: string | null
  title: string
  preview_text: string | null
  destination_route: string | null
  thumbnail_path: string | null
  requires_attention: boolean
  metadata: Record<string, unknown>
  created_at: string
  actor?: DirectoryProfile | null
  project?: Project | null
}

export interface NotificationPreferences {
  user_id: string
  mentions_enabled: boolean
  replies_to_my_comments: boolean
  assigned_project_comments: boolean
  assigned_project_photos: boolean
  general_project_activity: boolean
  attendance_alerts: boolean
  requires_attention_enabled: boolean
  company_updates_enabled?: boolean
  admin_feed_mode: 'all' | 'high_priority' | 'assigned_only'
  updated_at: string
}

export interface ActivityLog {
  id: string
  organization_id: string
  actor_id: string | null
  entity_type: string
  entity_id: string | null
  action: string
  metadata: Record<string, unknown>
  created_at: string
  actor?: DirectoryProfile
}

export interface WorkerStatusUpdate {
  id: string
  organization_id: string
  user_id: string
  project_id: string | null
  status: WorkforceStatus
  note: string | null
  created_at: string
  project?: Project
}

export interface CurrentWorkerStatus {
  id: string
  organization_id: string
  user_id: string
  project_id: string | null
  status: WorkforceStatus
  note: string | null
  updated_at: string
  first_name: string
  last_name: string
  /** Null unless the viewer may see this person's email. */
  email: string | null
  role: UserRole
  company_name: string | null
  project_name: string | null
  avatar_url: string | null
  is_active?: boolean
}

export interface AttendanceRecord {
  id: string
  organization_id: string
  user_id: string
  project_id: string | null
  clock_in_time: string
  clock_out_time: string | null
  total_hours: number | null
  paid_hours: number | null
  break_seconds: number
  workflow_status: AttendanceWorkflowStatus | null
  active_break_started_at: string | null
  geofence_enforced: boolean
  notes: string | null
  created_at: string
  updated_at: string
  project?: Project | null
  profile?: DirectoryProfile | null
}

export interface AttendanceEvent {
  id: string
  organization_id: string
  attendance_record_id: string
  user_id: string
  project_id: string | null
  action: AttendanceActionType
  server_timestamp: string
  employee_latitude: number | null
  employee_longitude: number | null
  device_accuracy_meters: number | null
  project_latitude: number | null
  project_longitude: number | null
  calculated_distance_meters: number | null
  authorized_radius_meters: number | null
  validation_result: AttendanceValidationResult
  session_id: string | null
  device_info: Record<string, unknown> | null
  created_at: string
}

export interface AttendanceAttempt {
  id: string
  organization_id: string
  user_id: string
  project_id: string | null
  attendance_record_id: string | null
  action: AttendanceActionType
  server_timestamp: string
  employee_latitude: number | null
  employee_longitude: number | null
  device_accuracy_meters: number | null
  project_latitude: number | null
  project_longitude: number | null
  calculated_distance_meters: number | null
  authorized_radius_meters: number | null
  max_accuracy_meters: number | null
  validation_result: AttendanceValidationResult
  rejection_reason: string | null
  session_id: string | null
  device_info: Record<string, unknown> | null
  idempotency_key: string | null
  created_at: string
  profile?: DirectoryProfile | null
  project?: Project | null
}

export interface AttendanceExceptionRequest {
  id: string
  organization_id: string
  user_id: string
  project_id: string
  requested_action: AttendanceActionType
  server_timestamp: string
  employee_latitude: number | null
  employee_longitude: number | null
  device_accuracy_meters: number | null
  calculated_distance_meters: number | null
  explanation: string
  photo_path: string | null
  status: ExceptionRequestStatus
  admin_decision_by: string | null
  admin_note: string | null
  decided_at: string | null
  resulting_attendance_record_id: string | null
  attendance_record_id?: string | null
  work_date?: string | null
  idempotency_key?: string | null
  correction_id?: string | null
  duplicate_of_request_id?: string | null
  follow_up_note?: string | null
  review_started_at?: string | null
  revision?: number
  created_at: string
  updated_at: string
  profile?: DirectoryProfile | null
  project?: Project | null
}

export interface AttendanceCorrection {
  id: string
  organization_id: string
  attendance_record_id: string
  corrected_by: string
  reason: string
  original_values: Record<string, unknown>
  corrected_values: Record<string, unknown>
  exception_request_id?: string | null
  correction_mode?: string | null
  correction_reason_code?: string | null
  administrative_notes?: string | null
  original_timeline?: unknown
  corrected_timeline?: unknown
  original_totals?: Record<string, unknown> | null
  corrected_totals?: Record<string, unknown> | null
  revision?: number
  creation_source?: string | null
  idempotency_key?: string | null
  created_at: string
  corrector?: DirectoryProfile | null
}

export interface AttendanceActionResult {
  ok: boolean
  validation_result: AttendanceValidationResult
  rejection_reason?: string | null
  attempt_id?: string
  event_id?: string
  attendance_record_id?: string
  workflow_status?: AttendanceWorkflowStatus
  server_timestamp?: string
  distance_meters?: number | null
  authorized_radius_meters?: number
  max_accuracy_meters?: number
  allow_exception_request?: boolean
  paid_hours?: number | null
  break_seconds?: number | null
  total_hours?: number | null
  closeout_required?: boolean
  project_id?: string | null
}

export type WorkerStatusAction =
  | 'activated'
  | 'deactivated'
  | 'suspended'
  | 'restored'
  | 'archived'
  | 'unarchived'
  | 'approved'
  | 'rejected'
  | 'onboarding_completed'

export interface WorkerStatusHistory {
  id: string
  organization_id: string
  worker_id: string
  changed_by: string | null
  action: WorkerStatusAction
  reason: string
  previous_values: Record<string, unknown>
  new_values: Record<string, unknown>
  created_at: string
}

export interface FormDraftRecord {
  id: string
  organization_id: string
  owner_user_id: string
  draft_type: string
  entity_type: string | null
  entity_id: string | null
  project_id: string | null
  context_key: string
  payload: Record<string, unknown>
  schema_version: number
  status: string
  published_entity_id: string | null
  revision: number
  device_ref: string | null
  expires_at: string
  last_opened_at: string | null
  last_saved_at: string
  discarded_at: string | null
  created_at: string
  updated_at: string
}

export interface CompanyUpdateProjectRef {
  update_id: string
  project_id: string
  created_at: string
}

export interface ProjectNoteProjectRef {
  note_id: string
  project_id: string
  created_at: string
}

export interface ProjectNoteMention {
  id: string
  note_id: string
  mentioned_user_id: string
  created_at: string
}

/** Nearby Finder: a supplier or food spot Tamay management saved (typed in by staff). */
export interface NearbySavedPlace {
  id: string
  organization_id: string
  place_type: 'supplier' | 'food'
  category: string
  business_name: string
  address: string
  latitude: number | null
  longitude: number | null
  phone: string | null
  website: string | null
  note: string | null
  is_preferred: boolean
  archived_at: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface WorkScheduleEntry {
  id: string
  organization_id: string
  project_id: string
  work_date: string
  start_time: string
  end_time: string | null
  task: string
  notes: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
  project?: Pick<
    Project,
    | 'id'
    | 'name'
    | 'status'
    | 'job_site_address'
    | 'location'
    | 'latitude'
    | 'longitude'
    | 'location_verification_status'
    | 'archived_at'
  > | null
  assignees?: WorkScheduleAssignee[]
}

export interface WorkScheduleAssignee {
  entry_id: string
  profile_id: string
  organization_id: string
  created_at: string
  profile?: Pick<
    Profile,
    'id' | 'first_name' | 'last_name' | 'role' | 'approval_status' | 'is_active' | 'archived_at'
  > | null
}

/** Row returned by `get_my_project_contact` — resolved project contact only. */
export interface MyProjectContact {
  project_id: string
  client_name: string | null
  client_phone: string | null
}

/** Row returned by `get_my_work_schedule` — operational fields only. */
export interface MyWorkScheduleItem {
  entry_id: string
  work_date: string
  start_time: string
  end_time: string | null
  task: string
  notes: string | null
  project_id: string
  project_name: string
  project_address: string | null
  project_latitude: number | null
  project_longitude: number | null
  client_name: string | null
  client_phone: string | null
  crew: string[]
  updated_at: string
}

export interface WorkScheduleConflict {
  profile_id: string
  name: string
  entry_id: string
  project_name: string
  start_time: string
  end_time: string | null
}

export interface SaveWorkScheduleResult {
  entry_id: string
  auto_assigned: string[]
  double_booked: WorkScheduleConflict[]
}

/** Hand-maintained until `supabase gen types` is wired to production. */
type AsRow<T> = T & Record<string, unknown>

type Fk<Name extends string, Col extends string, To extends string> = {
  foreignKeyName: Name
  columns: [Col]
  isOneToOne: false
  referencedRelation: To
  referencedColumns: ['id']
}

type Table<Row, Rel extends Fk<string, string, string>[] = []> = {
  Row: AsRow<Row>
  Insert: AsRow<Partial<Row>>
  Update: AsRow<Partial<Row>>
  Relationships: Rel
}

type View<Row> = {
  Row: AsRow<Row>
  Relationships: []
}

type Rpc<Args extends Record<string, unknown> = Record<string, unknown>, Returns = unknown> = {
  Args: Args
  Returns: Returns
}

export interface Database {
  public: {
    Tables: {
      organizations: Table<Organization>
      roles: Table<RoleOption>
      profiles: Table<Profile>
      projects: Table<Project>
      project_payments: Table<ProjectPayment>
      project_receipts: Table<ProjectReceipt>
      project_payment_audit: Table<ProjectFinancialAudit>
      recovery_registry: Table<RecoveryRegistryRow>
      payments: Table<
        Payment,
        [
          Fk<'payments_project_id_fkey', 'project_id', 'projects'>,
          Fk<'payments_recipient_id_fkey', 'recipient_id', 'profiles'>,
          Fk<'payments_created_by_fkey', 'created_by', 'profiles'>,
        ]
      >
      project_assignments: Table<
        ProjectAssignment,
        [
          Fk<'project_assignments_profile_id_fkey', 'profile_id', 'profiles'>,
          Fk<'project_assignments_project_id_fkey', 'project_id', 'projects'>,
          Fk<'project_assignments_assigned_by_fkey', 'assigned_by', 'profiles'>,
        ]
      >
      assignment_history: Table<
        AssignmentHistory,
        [
          Fk<'assignment_history_profile_id_fkey', 'profile_id', 'profiles'>,
          Fk<'assignment_history_project_id_fkey', 'project_id', 'projects'>,
          Fk<'assignment_history_performed_by_fkey', 'performed_by', 'profiles'>,
        ]
      >
      project_notes: Table<
        ProjectNote,
        [
          Fk<'project_notes_project_id_fkey', 'project_id', 'projects'>,
          Fk<'project_notes_author_id_fkey', 'author_id', 'profiles'>,
          Fk<'project_notes_parent_id_fkey', 'parent_id', 'project_notes'>,
        ]
      >
      project_note_mentions: Table<ProjectNoteMention>
      project_note_project_refs: Table<ProjectNoteProjectRef>
      project_requests: Table<
        ProjectRequest,
        [
          Fk<'project_requests_client_id_fkey', 'client_id', 'profiles'>,
          Fk<'project_requests_converted_project_id_fkey', 'converted_project_id', 'projects'>,
        ]
      >
      project_request_files: Table<
        ProjectRequestFile,
        [
          Fk<'project_request_files_request_id_fkey', 'request_id', 'project_requests'>,
          Fk<'project_request_files_uploaded_by_fkey', 'uploaded_by', 'profiles'>,
        ]
      >
      certifications: Table<
        Certification,
        [
          Fk<'certifications_profile_id_fkey', 'profile_id', 'profiles'>,
          Fk<'certifications_created_by_fkey', 'created_by', 'profiles'>,
        ]
      >
      documents: Table<
        DocumentRecord,
        [
          Fk<'documents_owner_id_fkey', 'owner_id', 'profiles'>,
          Fk<'documents_uploaded_by_fkey', 'uploaded_by', 'profiles'>,
          Fk<'documents_project_id_fkey', 'project_id', 'projects'>,
        ]
      >
      document_delete_requests: Table<
        DocumentDeleteRequest,
        [
          Fk<'document_delete_requests_document_id_fkey', 'document_id', 'documents'>,
          Fk<'document_delete_requests_certification_id_fkey', 'certification_id', 'certifications'>,
          Fk<'document_delete_requests_requested_by_fkey', 'requested_by', 'profiles'>,
          Fk<'document_delete_requests_reviewed_by_fkey', 'reviewed_by', 'profiles'>,
        ]
      >
      notifications: Table<
        Notification,
        [
          Fk<'notifications_recipient_id_fkey', 'recipient_id', 'profiles'>,
          Fk<'notifications_actor_id_fkey', 'actor_id', 'profiles'>,
          Fk<'notifications_project_id_fkey', 'project_id', 'projects'>,
        ]
      >
      project_activity_events: Table<
        ProjectActivityEvent,
        [
          Fk<'project_activity_events_actor_id_fkey', 'actor_id', 'profiles'>,
          Fk<'project_activity_events_project_id_fkey', 'project_id', 'projects'>,
        ]
      >
      company_updates: Table<
        CompanyUpdate,
        [
          Fk<'company_updates_author_id_fkey', 'author_id', 'profiles'>,
          Fk<'company_updates_parent_id_fkey', 'parent_id', 'company_updates'>,
        ]
      >
      company_update_project_refs: Table<
        CompanyUpdateProjectRef,
        [
          Fk<'company_update_project_refs_update_id_fkey', 'update_id', 'company_updates'>,
          Fk<'company_update_project_refs_project_id_fkey', 'project_id', 'projects'>,
        ]
      >
      notification_preferences: Table<NotificationPreferences>
      activity_log: Table<
        ActivityLog,
        [Fk<'activity_log_actor_id_fkey', 'actor_id', 'profiles'>]
      >
      worker_status_updates: Table<
        WorkerStatusUpdate,
        [
          Fk<'worker_status_updates_user_id_fkey', 'user_id', 'profiles'>,
          Fk<'worker_status_updates_project_id_fkey', 'project_id', 'projects'>,
        ]
      >
      worker_status_history: Table<
        WorkerStatusHistory,
        [
          Fk<'worker_status_history_worker_id_fkey', 'worker_id', 'profiles'>,
          Fk<'worker_status_history_changed_by_fkey', 'changed_by', 'profiles'>,
        ]
      >
      form_drafts: Table<FormDraftRecord>
      attendance_records: Table<AttendanceRecord>
      attendance_events: Table<AttendanceEvent>
      attendance_attempts: Table<AttendanceAttempt>
      attendance_exception_requests: Table<AttendanceExceptionRequest>
      attendance_corrections: Table<AttendanceCorrection>
      nearby_saved_places: Table<NearbySavedPlace>
      subcontractor_requirements: Table<
        SubcontractorRequirementRow,
        [Fk<'subcontractor_requirements_profile_id_fkey', 'profile_id', 'profiles'>]
      >
      work_orders: Table<
        WorkOrderRecord,
        [
          Fk<'work_orders_subcontractor_id_fkey', 'subcontractor_id', 'profiles'>,
          Fk<'work_orders_project_id_fkey', 'project_id', 'projects'>,
        ]
      >
      work_order_updates: Table<
        WorkOrderUpdateRecord,
        [
          Fk<'work_order_updates_work_order_id_fkey', 'work_order_id', 'work_orders'>,
          Fk<'work_order_updates_author_id_fkey', 'author_id', 'profiles'>,
        ]
      >
      work_order_files: Table<
        WorkOrderFileRecord,
        [Fk<'work_order_files_work_order_id_fkey', 'work_order_id', 'work_orders'>]
      >
      work_order_offers: Table<
        WorkOrderOfferRecord,
        [
          Fk<'work_order_offers_work_order_id_fkey', 'work_order_id', 'work_orders'>,
          Fk<'work_order_offers_subcontractor_id_fkey', 'subcontractor_id', 'profiles'>,
        ]
      >
      daily_project_closeouts: Table<
        DailyProjectCloseout,
        [
          Fk<'daily_project_closeouts_project_id_fkey', 'project_id', 'projects'>,
          Fk<'daily_project_closeouts_responsible_profile_id_fkey', 'responsible_profile_id', 'profiles'>,
          Fk<'daily_project_closeouts_completed_by_fkey', 'completed_by', 'profiles'>,
          Fk<'daily_project_closeouts_override_by_fkey', 'override_by', 'profiles'>,
          Fk<'daily_project_closeouts_project_note_id_fkey', 'project_note_id', 'project_notes'>,
          Fk<
            'daily_project_closeouts_internal_project_note_id_fkey',
            'internal_project_note_id',
            'project_notes'
          >,
        ]
      >
      project_material_finishes: Table<
        ProjectMaterialFinish,
        [
          Fk<'project_material_finishes_project_id_fkey', 'project_id', 'projects'>,
          Fk<'project_material_finishes_added_by_fkey', 'added_by', 'profiles'>,
        ]
      >
      project_material_finish_photos: Table<
        ProjectMaterialFinishPhoto,
        [
          Fk<
            'project_material_finish_photos_material_finish_id_fkey',
            'material_finish_id',
            'project_material_finishes'
          >,
          Fk<'project_material_finish_photos_uploaded_by_fkey', 'uploaded_by', 'profiles'>,
        ]
      >
      subcontractor_profiles: Table<
        SubcontractorCompanyProfile,
        [Fk<'subcontractor_profiles_profile_id_fkey', 'profile_id', 'profiles'>]
      >
      work_schedule_entries: Table<
        WorkScheduleEntry,
        [
          Fk<'work_schedule_entries_project_id_fkey', 'project_id', 'projects'>,
          Fk<'work_schedule_entries_created_by_fkey', 'created_by', 'profiles'>,
          Fk<'work_schedule_entries_updated_by_fkey', 'updated_by', 'profiles'>,
        ]
      >
      work_schedule_assignees: Table<
        WorkScheduleAssignee,
        [
          Fk<'work_schedule_assignees_entry_id_fkey', 'entry_id', 'work_schedule_entries'>,
          Fk<'work_schedule_assignees_profile_id_fkey', 'profile_id', 'profiles'>,
        ]
      >
    }
    Views: {
      current_worker_statuses: View<CurrentWorkerStatus>
    }
    Functions: {
      record_attendance_action: Rpc
      correct_attendance_record: Rpc
      submit_attendance_exception: Rpc
      resolve_attendance_exception: Rpc
      verify_project_location: Rpc
      convert_project_request: Rpc
      admin_hard_delete_project: Rpc
      get_worker_eligibility: Rpc
      set_worker_status: Rpc
      admin_clock_out_worker: Rpc<{ p_user_id: string; p_note?: string | null }, { ok: boolean; clocked_out: boolean; message: string }>
      set_daily_update_responsible: Rpc<
        { p_project_id: string; p_profile_id: string; p_work_date?: string | null },
        DailyProjectCloseout
      >
      clear_daily_update_responsible: Rpc<
        { p_project_id: string; p_work_date?: string | null },
        DailyProjectCloseout
      >
      complete_daily_project_closeout: Rpc<
        {
          p_project_id: string
          p_work_completed: string
          p_next_workday_plan: string
          p_materials_needed?: string | null
          p_no_materials_needed?: boolean
          p_tools_needed?: string | null
          p_no_tools_needed?: boolean
          p_issues_notes?: string | null
          p_no_issues?: boolean
          p_project_note_id?: string | null
          p_internal_project_note_id?: string | null
          p_work_date?: string | null
        },
        DailyProjectCloseout
      >
      override_daily_project_closeout: Rpc<
        {
          p_project_id: string
          p_reason: string
          p_work_date?: string | null
          p_profile_id?: string | null
        },
        DailyProjectCloseout
      >
      closeout_blocks_work_ended: Rpc<
        { p_user_id: string; p_project_id: string; p_as_of?: string | null },
        boolean
      >
      app_work_date: Rpc<{ p_at?: string | null }, string>
      run_certification_maintenance: Rpc
      subcontractor_requirement_items: Rpc<{ p_profile_id: string }, SubcontractorRequirementItem[]>
      subcontractor_readiness: Rpc<{ p_profile_ids: string[] }, SubcontractorReadiness[]>
      submit_subcontractor_document: Rpc<
        {
          p_requirement_key: SubcontractorRequirementKey
          p_storage_path: string
          p_file_name: string
          p_mime_type?: string | null
          p_file_size?: number | null
          p_expires_on?: string | null
          p_license_type?: string | null
          p_requirement_id?: string | null
        },
        string
      >
      review_subcontractor_document: Rpc<
        { p_document_id: string; p_approve: boolean; p_note?: string | null },
        SubcontractorReviewStatus
      >
      set_subcontractor_requirement: Rpc<
        { p_profile_id: string; p_requirement_key: SubcontractorRequirementKey; p_required: boolean },
        null
      >
      add_subcontractor_custom_requirement: Rpc<
        { p_profile_id: string; p_label: string; p_required?: boolean; p_needs_expiration?: boolean },
        string
      >
      work_order_project_summaries: Rpc<{ p_work_order_ids: string[] }, WorkOrderProjectSummary[]>
      update_work_order_status: Rpc<
        { p_work_order_id: string; p_action: 'start' | 'complete' | 'close' },
        WorkOrderStatus
      >
      send_work_order_offers: Rpc<{ p_work_order_id: string; p_subcontractor_ids: string[] }, number>
      respond_to_work_order: Rpc<
        { p_work_order_id: string; p_accept: boolean; p_agree?: boolean; p_reason?: string | null },
        'accepted' | 'declined'
      >
      submit_work_order_document: Rpc<
        {
          p_work_order_id: string
          p_category: WorkOrderDocumentCategory
          p_path: string
          p_name: string
          p_mime_type?: string | null
          p_file_size?: number | null
        },
        string
      >
      review_work_order_document: Rpc<{ p_file_id: string; p_approve: boolean; p_note?: string | null }, 'approved' | 'rejected'>
      add_work_order_update: Rpc<
        {
          p_work_order_id: string
          p_completed_today?: string | null
          p_next_steps?: string | null
          p_issue_question?: string | null
          p_photos?: Array<{ path: string; name: string; mime_type?: string | null; file_size?: number | null }>
        },
        string
      >
      update_my_work_order: Rpc<
        { p_assignment_id: string; p_action: 'start' | 'complete'; p_note?: string | null },
        AssignmentWorkStatus
      >
      list_profiles: Rpc<
        {
          p_ids?: string[] | null
          p_roles?: string[] | null
          p_search?: string | null
          p_include_archived?: boolean
          p_approval_status?: ApprovalStatus | null
        },
        Profile[]
      >
      request_document_delete: Rpc<{ p_document_id: string; p_reason: string }, string>
      request_certification_delete: Rpc<{ p_certification_id: string; p_reason: string }, string>
      review_document_delete: Rpc<
        { p_request_id: string; p_approve: boolean; p_review_note?: string | null },
        { status: DocumentDeleteRequestStatus; request_id: string }
      >
      set_certification_proof: Rpc<
        {
          p_certification_id: string
          p_storage_path: string
          p_file_name: string
          p_mime_type?: string | null
          p_file_size?: number | null
        },
        string | null
      >
      remove_certification: Rpc<{ p_certification_id: string }, string | null>
      register_project_note_mentions: Rpc
      register_project_note_project_refs: Rpc
      register_company_update_extras: Rpc
      list_company_updates: Rpc<{ p_limit?: number }, CompanyUpdate[]>
      post_company_update: Rpc<
        {
          p_content?: string | null
          p_photo_path?: string | null
          p_parent_id?: string | null
          p_audience_type?: CompanyUpdateAudience
          p_replies_enabled?: boolean
          p_requires_attention?: boolean
          p_notify_project_team?: boolean
          p_mentioned_user_ids?: string[]
          p_project_ids?: string[]
          p_audience_user_ids?: string[]
        },
        CompanyUpdate
      >
      get_form_draft: Rpc
      upsert_form_draft: Rpc
      discard_form_draft: Rpc
      publish_form_draft: Rpc
      list_my_form_drafts: Rpc
      get_my_work_schedule: Rpc<{ p_from: string; p_to: string }, MyWorkScheduleItem[]>
      save_work_schedule_entry: Rpc<
        {
          p_project_id: string
          p_work_date: string
          p_start_time: string
          p_task: string
          p_assignee_ids: string[]
          p_end_time?: string | null
          p_notes?: string | null
          p_entry_id?: string | null
        },
        SaveWorkScheduleResult
      >
      delete_work_schedule_entry: Rpc<{ p_id: string }, null>
      set_project_primary_client: Rpc<{ p_project_id: string; p_profile_id: string }, string>
      get_my_project_contact: Rpc<{ p_project_id: string }, MyProjectContact[]>
      void_project_payment: Rpc<{ p_payment_id: string; p_reason: string }, ProjectPayment>
      restore_project_payment: Rpc<
        { p_payment_id: string; p_confirm_duplicate_id?: string | null; p_note?: string | null },
        ProjectPayment
      >
      register_historical_voided_payments: Rpc<Record<string, never>, number>
      list_client_voided_payment_summaries: Rpc<
        { p_project_id: string },
        Array<{
          id: string
          label: string
          expected_amount: number | string
          actual_amount: number | string
          received_on: string | null
          status: string
          method: string | null
        }>
      >
      recover_record: Rpc<{ p_record_type: string; p_record_id: string; p_reason?: string | null }, Record<string, unknown>>
      inspect_recovery_record: Rpc<{ p_registry_id: string }, Record<string, unknown>>
      restore_recovery_record: Rpc<{ p_registry_id: string; p_note?: string | null }, Record<string, unknown>>
      permanently_delete_recovery_record: Rpc<{ p_registry_id: string; p_reason: string }, Record<string, unknown>>
      register_historical_recovery_records: Rpc<Record<string, never>, number>
      set_recovery_administrator_access: Rpc<
        { p_profile_id: string; p_can_restore: boolean; p_can_permanent_delete: boolean },
        Profile
      >
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
