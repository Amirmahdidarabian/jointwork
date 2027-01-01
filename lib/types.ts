export type ProjectStatus = 'active' | 'pending_start' | 'paused' | 'delayed' | 'completed' | 'draft';
export type ProjectRole = 'project_manager' | 'team_lead' | 'team_member' | 'client' | 'partner';
export type DisciplineKey = 'architecture' | 'civil' | 'mep' | 'electrical';

export type PermissionKey =
  | 'view_project'
  | 'manage_members'
  | 'assign_tasks'
  | 'update_progress'
  | 'approve_changes'
  | 'manage_files'
  | 'access_meetings'
  | 'manage_roles'
  | 'manage_procurement'
  | 'verify_invoices'
  | 'manage_bim'
  | 'view_activity_logs';

export type TaskStatus =
  | 'not_started'
  | 'in_progress'
  | 'pending_review'
  | 'completed'
  | 'overdue';

export type TaskPriority = 'high' | 'medium' | 'low';

export type MeetingSourceType = 'in_person_recording' | 'uploaded_audio' | 'chat_voice';
export type MeetingProcessingStatus =
  | 'uploaded'
  | 'transcribing'
  | 'transcribed'
  | 'analyzing'
  | 'ready'
  | 'error';

export type ReportStatus =
  | 'draft'
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'needs_revision';

export type DecisionStatus =
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'needs_revision';

export type DecisionKind = 'decision' | 'change_request';
export type DecisionImpactType = 'schedule' | 'design' | 'coordination' | 'cost';

export interface User {
  id: string;
  username?: string;
  passwordHash?: string; // Server-only scrypt hash; never returned to clients
  fullName: string;
  email: string;
  phone: string;
  jobTitle: string; // Professional title — distinct from project role
  primaryDiscipline: DisciplineKey;
  avatarInitials: string;
  avatarColor: string;
  weeklyCapacityHours: number;
  isSystemAdmin?: boolean;
  isFinanceReviewer?: boolean;
  sessionVersion?: number;
  createdByUserId?: string;
  createdAt?: string;
}

export interface Project {
  id: string;
  title: string;
  projectType: string;
  startDate: string; // ISO YYYY-MM-DD
  targetDurationDays: number;
  endDate: string; // ISO YYYY-MM-DD
  managerId: string;
  status: ProjectStatus;
  description: string;
  scheduleVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTeam {
  id: string;
  projectId: string;
  discipline: DisciplineKey;
  name: string;
  party?: import('./projectOrganization').ProjectParty;
  organizationUnitId?: string;
  organizationName?: string;
}

export interface ProjectMembership {
  id: string;
  projectId: string;
  userId: string;
  teamId: string;
  projectRole: ProjectRole;
  positionTitle?: string;
}

export interface ProjectRolePermissions {
  projectId: string;
  roles: Record<Exclude<ProjectRole, 'client' | 'partner'>, Record<PermissionKey, boolean>>;
}

export interface SkillCriterion {
  id: string;
  label: string;
  weight: number;
}

export interface DisciplineRubric {
  discipline: DisciplineKey;
  title: string;
  criteria: SkillCriterion[];
}

export interface SkillAssessment {
  id: string;
  userId: string;
  discipline: DisciplineKey;
  scores: Record<string, number>; // 0..100 per criterion id
  overallScore: number;
  notes?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ScoreRevisionRecord {
  id: string;
  userId: string;
  projectId: string;
  discipline: DisciplineKey;
  criterionId: string;
  criterionLabel: string;
  originalScore: number;
  proposedScore: number;
  finalScore: number | null;
  status: 'pending_review' | 'approved' | 'rejected';
  reason: string;
  supportingRecordIds: string[];
  supportingSummary: string;
  proposedBy: 'ai' | 'manager';
  reviewerId?: string;
  reviewedAt?: string;
  createdAt: string;
}

export type PhaseStageKey = 'phase_0' | 'phase_1' | 'phase_2' | 'execution' | 'custom';

export interface ProjectPhase {
  id: string;
  projectId: string;
  title: string;
  order: number;
  stageKey?: PhaseStageKey;
}

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
}

export type DateLockType = 'none' | 'start' | 'finish';
export type TaskLockType = DateLockType;

export interface DateLockRevision {
  id: string;
  lockType: DateLockType;
  previousDateTime: string | null;
  newDateTime: string | null;
  reason: string;
  actorId: string;
  createdAt: string;
}

export interface Task {
  id: string;
  projectId: string;
  phaseId: string;
  title: string;
  description: string;
  discipline: DisciplineKey;
  assigneeId: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  progress: number; // 0..100
  startDate: string; // ISO YYYY-MM-DD
  endDate: string; // ISO YYYY-MM-DD
  durationDays: number;
  baselineStartDate: string;
  baselineEndDate: string;
  baselineDurationDays: number;
  estimatedHours: number | null;
  dependencyIds: string[]; // Finish-to-Start predecessors
  subtasks: Subtask[];
  workPackage?: string; // e.g. 'تجهیز کارگاه و ایمنی', 'گودبرداری و سازه نگهبان', 'فونداسیون و اسکلت'
  standardRef?: string; // e.g. 'ضابطه ۸۵۵', 'نشریه ۵۵ — فصل کارهای بتنی'
  // Fixed-date / locked schedule fields (Section 4)
  lockType?: DateLockType;
  lockedDateTime?: string | null; // e.g. '2026-12-10T08:00'
  scheduledStartTime?: string; // e.g. '08:00'
  scheduledEndTime?: string; // e.g. '16:00'
  actualStartDate?: string | null;
  actualEndDate?: string | null;
  lockReason?: string;
  lockHistory?: DateLockRevision[];
  blockerNote?: string;
  completionNote?: string;
  sourceDecisionId?: string;
  sourceReportId?: string;
  sourceMeetingId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleConflict {
  lockedTaskId: string;
  lockedTaskTitle: string;
  lockType: DateLockType;
  lockedDateTime: string;
  predecessorTaskId: string;
  predecessorTaskTitle: string;
  predecessorForecastEnd: string;
  latestFeasiblePredecessorDeadline: string;
  overlapMinutes: number;
  severity: 'conflict' | 'early_warning';
  affectedTaskIds: string[];
  message: string;
}

export interface TranscriptSegment {
  id: string;
  speakerKey: string;
  speakerName: string;
  overriddenIndividually?: boolean;
  startSec: number;
  endSec: number;
  text: string;
}

export interface MeetingAnalysis {
  topic: string;
  summary: string;
  decisions: Array<{
    title: string;
    reason: string;
    impactType: DecisionImpactType;
    ambiguous?: boolean;
    needsReviewNote?: string;
  }>;
  actionItems: Array<{
    title: string;
    assigneeHint: string;
    dueHint: string;
  }>;
  ambiguities: string[];
  analyzedAt: string;
}

export interface MeetingRecord {
  id: string;
  projectId: string;
  title: string;
  sourceType: MeetingSourceType;
  status: MeetingProcessingStatus;
  recordedAt: string;
  durationSec: number;
  uploadedBy: string;
  audioFileId?: string;
  audioFileName?: string;
  audioMimeType?: string;
  sourceChatMessageId?: string;
  speakerMap: Record<string, string>;
  transcriptSegments: TranscriptSegment[];
  analysis?: MeetingAnalysis;
  errorMessage?: string;
}

export interface ChatChannel {
  id: string;
  projectId: string;
  name: string;
  subtitle: string;
  avatarInitials: string;
  avatarBg: string;
  participantIds: string[];
}

export interface ChatMessage {
  id: string;
  channelId: string;
  projectId: string;
  senderId: string;
  kind: 'text' | 'voice';
  text?: string;
  audioFileId?: string;
  audioMimeType?: string;
  audioDurationSec?: number;
  createdAt: string;
  transcriptText?: string;
  analysisSummary?: string;
  analysisStatus?: 'idle' | 'processing' | 'ready' | 'error';
  analysisError?: string;
  linkedMeetingId?: string;
}

export interface ReportAttachment {
  fileId: string;
  name: string;
  fileType: string;
}

export interface ReportReviewEntry {
  id: string;
  version: number;
  reviewerId: string;
  action: 'submitted' | 'approved' | 'rejected' | 'needs_revision' | 'resubmitted';
  reason?: string;
  createdAt: string;
}

export interface Report {
  id: string;
  projectId: string;
  title: string;
  reportType: string;
  summary: string;
  authorId: string;
  recipientId: string | null;
  status: ReportStatus;
  version: number;
  sourceType: 'meeting' | 'chat_voice' | 'manual';
  sourceMeetingId?: string;
  sourceSegmentId?: string;
  sourceChatMessageId?: string;
  attachments: ReportAttachment[];
  reviewHistory: ReportReviewEntry[];
  versions: Array<{
    version: number;
    title: string;
    summary: string;
    savedAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleChangeSpec {
  kind: 'extend_task' | 'add_task' | 'shift_task';
  targetTaskId?: string;
  durationDeltaDays?: number;
  shiftDays?: number;
  newTaskTitle?: string;
  newTaskPhaseId?: string;
  newTaskDiscipline?: DisciplineKey;
  newTaskDurationDays?: number;
  newTaskPredecessorIds?: string[];
  newTaskAssigneeId?: string | null;
}

export interface ScheduleTaskDiff {
  taskId: string;
  title: string;
  isNew?: boolean;
  isSuccessor?: boolean;
  beforeStart: string;
  beforeEnd: string;
  afterStart: string;
  afterEnd: string;
  deltaDays: number;
}

export interface ScheduleImpactPreview {
  baseScheduleVersion: number;
  projectEndBefore: string;
  projectEndAfter: string;
  projectEndDeltaDays: number;
  affectedTasks: ScheduleTaskDiff[];
  conflicts?: ScheduleConflict[];
  computedAt: string;
}

export interface DecisionItem {
  id: string;
  code: string;
  projectId: string;
  reportId?: string;
  sourceMeetingId?: string;
  sourceSegmentId?: string;
  title: string;
  reason: string;
  kind: DecisionKind;
  impactType: DecisionImpactType;
  affectedTaskId?: string;
  proposedAssigneeId?: string | null;
  proposedEffectLabel: string;
  scheduleSpec?: ScheduleChangeSpec;
  lastPreview?: ScheduleImpactPreview;
  linkedEstimateId?: string;
  status: DecisionStatus;
  createdBy: string;
  createdAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewReason?: string;
  appliedIdempotencyKey?: string;
  appliedTaskId?: string;
}

export interface ProjectFolder {
  id: string;
  projectId: string;
  name: string;
}

export interface FileVersionEntry {
  // Undefined shares with project members, [] limits access to document managers and approvers.
  taskIds?: string[];
  version: number;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  storageKey: string;
  uploadedBy: string;
  uploadedAt: string;
  note?: string;
}

export interface ProjectFile {
  id: string;
  projectId: string;
  folderId: string;
  name: string;
  fileType: 'PDF' | 'DWG' | 'IFC' | '3D' | 'IMAGE' | 'AUDIO' | 'XLSX' | 'OTHER';
  currentVersion: number;
  versions: FileVersionEntry[];
  updatedAt: string;
}

export interface NotificationItem {
  id: string;
  projectId: string;
  userId: string;
  title: string;
  body: string;
  linkHref: string;
  category: 'task' | 'report' | 'decision' | 'approval' | 'schedule' | 'procurement' | 'bim';
  read: boolean;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  projectId: string;
  actorId: string;
  actorLabel: string;
  eventType:
    | 'schedule_change'
    | 'decision_reviewed'
    | 'report_submitted'
    | 'report_reviewed'
    | 'task_updated'
    | 'role_updated'
    | 'file_uploaded'
    | 'project_updated'
    | 'procurement_updated'
    | 'invoice_verified'
    | 'bim_updated'
    | 'estimate_updated'
    | 'lock_revised'
    | 'delay_confirmed'
    | 'skill_revised';
  title: string;
  referenceLabel: string;
  beforeValue?: string;
  afterValue?: string;
  sourceDecisionId?: string;
  sourceReportId?: string;
  sourceMeetingId?: string;
  sourceTaskId?: string;
  createdAt: string;
}

/* ================= SECTION 1: PROCUREMENT, MATERIAL USAGE & INVOICES ================= */

export type InvoiceStatus =
  | 'unregistered' // ثبت‌نشده
  | 'needs_inquiry' // نیازمند استعلام
  | 'verified' // تأییدشده
  | 'discrepancy'; // دارای مغایرت

export type PurchaseStatus = 'draft' | 'finalized' | 'payment_approved';

export type DiscrepancyType =
  | 'overpurchase' // مازاد خرید
  | 'price_variance' // اختلاف نرخ
  | 'unit_mismatch' // واحد ناسازگار
  | 'unmatched_catalog' // بدون ردیف فهرست‌بها
  | 'duplicate_invoice' // فاکتور تکراری احتمالی
  | 'invoice_mismatch'; // مغایرت فاکتور

export type DiscrepancyStatus = 'open' | 'resolved' | 'approved_exception';

export interface PartialDelivery {
  id: string;
  deliveryDate: string;
  quantity: number;
  note?: string;
  recordedBy: string;
  recordedAt: string;
}

export interface InvoiceAllocation {
  purchaseId: string;
  allocatedAmountRial: number;
}

export interface InvoiceVerificationRecord {
  id: string;
  verifierId: string;
  method: 'manual_documented' | 'tax_provider_api';
  result: 'verified' | 'discrepancy' | 'pending';
  note: string;
  evidenceFileId?: string;
  evidenceFileName?: string;
  attachmentVersion: number;
  verifiedAt: string;
}

export interface PurchaseInvoice {
  id: string;
  projectId: string;
  sellerName: string;
  invoiceNumber: string;
  invoiceDate: string; // ISO YYYY-MM-DD
  totalAmountRial: number; // Fixed-precision integer Rials
  taxInvoiceId: string;
  status: InvoiceStatus;
  attachmentFileId?: string;
  attachmentFileName?: string;
  attachmentMimeType?: string;
  attachmentVersion: number;
  verifiedAttachmentVersion?: number;
  verifiedDataHash?: string;
  allocations: InvoiceAllocation[];
  verifications: InvoiceVerificationRecord[];
  preliminaryChecks: {
    fileUploaded: boolean;
    taxIdFormatValid: boolean;
    ocrStatus: 'not_run' | 'checked';
  };
  duplicateWarning?: string;
  updatedAt: string;
}

export interface PurchaseRecord {
  id: string;
  projectId: string;
  itemName: string;
  specification: string;
  supplier: string;
  purchaseDate: string; // ISO YYYY-MM-DD
  estimatedQuantity: number;
  orderedQuantity: number;
  unit: string;
  unitPriceRial: number; // Material purchase price in Rials (separate from installed rate)
  priceScope: 'material_only' | 'installed_work';
  relatedTaskId?: string;
  rateCatalogId?: string;
  rateItemId?: string;
  invoiceId?: string;
  deliveries: PartialDelivery[];
  status: PurchaseStatus;
  createdBy: string;
  finalizedBy?: string;
  finalizedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MaterialUsageRecord {
  id: string;
  projectId: string;
  purchaseId: string;
  relatedTaskId?: string;
  location: string; // e.g. 'بلوک الف'
  quantity: number;
  usageDate: string;
  note?: string;
  recordedBy: string;
  createdAt: string;
}

export interface ProcurementDiscrepancy {
  id: string;
  projectId: string;
  purchaseId: string;
  invoiceId?: string;
  type: DiscrepancyType;
  title: string;
  differenceLabel: string;
  status: DiscrepancyStatus;
  resolutionReason?: string;
  approvedCorrection?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  createdAt: string;
}

/* ================= SECTION 2 & 3: BIM / IFC, TAKEOFF, RATE CATALOG & COST ESTIMATES ================= */

export type QuantitySourceType =
  | 'ifc_model'
  | 'geometry_derived'
  | 'manual_correction'
  | 'missing_or_invalid';

export interface BimLayerDefinition {
  id: string;
  name: string;
  discipline: DisciplineKey;
  locked: boolean;
  colorHex: string;
}

export interface BimLayerSet {
  id: string;
  name: string;
  hiddenLayerIds: string[];
}

export type BimImportValidationStatus =
  | 'processing'
  | 'ready'
  | 'partially_readable'
  | 'invalid_or_unsupported';

export interface BimImportValidationReport {
  status: BimImportValidationStatus;
  parserName: string;
  parserVersion: string;
  schemaVersion: string;
  unitDetected: 'm' | 'mm' | 'ft' | 'unknown';
  checksumSha256: string;
  byteLength: number;
  georeferenceStatus: 'georeferenced' | 'unspecified' | 'ambiguous';
  georeferenceSummary: string;
  duplicateGuids: string[];
  parsedFlags: {
    shape: boolean;
    placements: boolean;
    units: boolean;
    properties: boolean;
    quantities: boolean;
    georeference: boolean;
  };
  warnings: string[];
}

export type ConstructionLayerRole =
  | 'finish'
  | 'insulation'
  | 'core'
  | 'air_gap'
  | 'membrane'
  | 'plaster';

export type ConstructionHatchType =
  | 'solid'
  | 'brick'
  | 'concrete'
  | 'insulation'
  | 'diagonal'
  | 'plaster'
  | 'steel'
  | 'glass'
  | 'wood';

export interface ConstructionLayer {
  id: string;
  name: string;
  thicknessMm: number;
  role: ConstructionLayerRole;
  hatch: ConstructionHatchType;
  color: string;
  thermalLambda?: number; // W/(m·K) for U-value calculation
}

export interface ConstructionComposite {
  id: string;
  code: string;
  name: string;
  category:
    | 'wall_ext'
    | 'wall_int'
    | 'wall_struct'
    | 'slab'
    | 'roof'
    | 'column'
    | 'beam'
    | 'door'
    | 'window';
  ifcClass: 'IfcWall' | 'IfcColumn' | 'IfcBeam' | 'IfcSlab' | 'IfcDoor' | 'IfcWindow';
  description: string;
  layers: ConstructionLayer[];
  fireRating: string;
  acousticRating?: string;
  defaultLayerName: string;
  isExternal: boolean;
  loadBearing: boolean;
}

export interface BimStoryLevel {
  id: string;
  index: number; // e.g. -1, 0, 1, 2
  name: string; // e.g. 'طبقه همکف'
  elevation: number; // meters from ±0.00
  heightToNext: number; // story height in meters
  visible: boolean;
}

export interface BimExtractedScheduleRow {
  globalId?: string;
  elementName?: string;
  values: Record<string, string | number | boolean>;
}

export interface BimExtractedSchedule {
  id: string;
  name: string;
  source: 'ifc_pset' | 'csv_xlsx';
  sourceFileName?: string;
  sourceFileId?: string;
  sourceFileVersion?: number;
  columns: string[];
  rows: BimExtractedScheduleRow[];
  importedAt?: string;
}

export interface BimElementQuantity {
  globalId: string;
  expressId: number;
  name: string;
  ifcType: string; // e.g. IfcWall, IfcSlab, IfcOpeningElement, IfcColumn
  storey: string;
  quantityType: 'area' | 'volume' | 'length' | 'count';
  originalUnit: string;
  normalizedUnit: string; // e.g. مترمربع, مترمکعب, عدد
  value: number;
  source: QuantitySourceType;
  missingQuantity?: boolean;
  uncertain?: boolean;
  // 3D bounding box & placement for deterministic relocation & Three.js visualization
  position: [number, number, number];
  dimensions: [number, number, number]; // width, height, depth (meters)
  rotationY?: number; // Radians around vertical Y axis (for angled ArchiCAD walls/beams/doors)
  // ArchiCAD / Revit Construction Assembly, Layer & Level Linking
  compositeId?: string; // e.g. EXT_W35, INT_W15, STR_W25, SLB_F32
  layerId?: string; // stable project-scoped layer ID (e.g. lyr_wall_ext, lyr_ifc_ref)
  layerName?: string; // e.g. 'معماری - دیوار خارجی'
  baseOffset?: number; // meters relative to home story elevation
  topLinkedStory?: string; // linked story name or 'free'
  // Type vs Instance & Origin Provenance
  originKind?: 'native' | 'ifc_reference';
  typeId?: string;
  typeRevision?: number;
  typeRevisionPolicy?: 'follow_type' | 'pinned';
  // Independent IFC vs Geometry quantity provenance
  ifcExportedValue?: number;
  ifcQuantitySet?: string;
  ifcQuantityName?: string;
  ifcQuantities?: Record<string, number>;
  ifcPropertySets?: Record<string, Record<string, string | number | boolean>>;
  ifcTypeName?: string;
  geometryDerivedValue?: number;
  geometryMethod?: string;
  quantityDiscrepancy?: number;
  // Optional 2D polygon + holes for analytical slabs
  polygon2D?: Array<[number, number]>;
  holes2D?: Array<Array<[number, number]>>;
  // Native IFC / BonsaiBIM authoring metadata
  typeCode?: string; // e.g. WT01, CT01, ST01 (IfcTypeProduct code)
  material?: string; // e.g. بتن مسلح C30, آجر سفال, شیشه دوجداره
  psets?: {
    isExternal?: boolean;
    loadBearing?: boolean;
    fireRating?: string;
    acousticRating?: string;
    reference?: string;
  };
  manualCorrection?: {
    previousValue: number;
    correctedValue: number;
    reason: string;
    authorId: string;
    correctedAt: string;
  };
}

export type BimSourceFormat = 'ifc' | 'rvt' | 'archicad';

export interface BimDrawingSheet {
  id: string;
  code: string;
  title: string;
  scale: string;
  discipline: string;
  kind: 'plan' | 'section' | 'elevation' | 'combined' | 'attached';
  source?: 'generated' | 'attached_pdf' | 'attached_dwg' | 'attached_dxf' | 'attached_image';
  fileId?: string;
  fileVersion?: number;
  fileName?: string;
  mimeType?: string;
  linkedView?: string;
  notes?: string;
  uploadedAt?: string;
}

export interface BimModelVersion {
  id: string;
  projectId: string;
  modelName: string;
  discipline: DisciplineKey;
  versionNumber: number;
  versionNote: string;
  status: 'uploading' | 'processing' | 'ready' | 'archived' | 'error';
  processingEngine: 'web_ifc' | 'ifc_openshell_worker' | 'sample_model' | 'revit_package' | 'archicad_package';
  sourceFormat?: BimSourceFormat;
  sourceSoftware?: string;
  importNotice?: string;
  checksumSha256?: string;
  byteLength?: number;
  validationReport?: BimImportValidationReport;
  sheets?: BimDrawingSheet[];
  schedules?: BimExtractedSchedule[];
  stories?: BimStoryLevel[];
  customComposites?: ConstructionComposite[];
  fileId?: string;
  fileName: string;
  schemaVersion: string;
  errorMessage?: string;
  elements: BimElementQuantity[];
  uploadedBy: string;
  uploadedAt: string;
}

export type ElementChangeStatus =
  | 'added'
  | 'removed'
  | 'quantity_changed'
  | 'relocated'
  | 'modified_both'
  | 'unchanged';

export interface BimComparisonRow {
  key: string;
  globalId: string;
  name: string;
  ifcType: string;
  quantityType: string;
  unit: string;
  beforeValue: number | null;
  afterValue: number | null;
  deltaValue: number;
  displacementMeters: number;
  status: ElementChangeStatus;
  uncertainMatch?: boolean;
  source: QuantitySourceType;
  missingQuantity?: boolean;
}

export interface ScheduleOfRatesItem {
  id: string;
  code: string;
  description: string;
  unit: string;
  rateRial: number; // Fixed-precision integer Rials
  scope: 'installed_work' | 'demolition' | 'reinstatement' | 'material_only';
  discipline: string;
  isSampleData?: boolean;
  isCustomApproved?: boolean;
  approvedBy?: string;
}

export interface ScheduleOfRatesCatalog {
  id: string;
  projectId: string;
  title: string;
  yearVersion: string;
  discipline: string;
  currency: 'IRR';
  sourceFileId?: string;
  sourceFileName: string;
  status: 'pending_confirmation' | 'confirmed';
  isSampleData?: boolean;
  validationSummary: {
    totalRows: number;
    validRows: number;
    warnings: string[];
  };
  items: ScheduleOfRatesItem[];
  confirmedBy?: string;
  confirmedAt?: string;
  createdAt: string;
}

export interface BimQuantityMapping {
  id: string;
  projectId: string;
  elementGlobalId: string;
  elementName: string;
  modelUnit: string;
  catalogId: string;
  rateItemId: string;
  demolitionRateItemId?: string;
  reinstatementRateItemId?: string;
  evidenceNote: string;
  unitConflict: boolean;
  confirmed: boolean;
  confirmedBy?: string;
  confirmedAt?: string;
}

export type ConstructionStage = 'unstarted' | 'in_progress' | 'installed';

export interface ChangeCostEstimateLine {
  id: string;
  operation: string;
  sourceElementName: string;
  sourceGlobalId: string;
  rateCode: string;
  rateDescription: string;
  unit: string;
  quantity: number;
  unitRateRial: number;
  amountRial: number; // Fixed-precision integer Rials
  assumption: string;
}

export interface ChangeCostEstimateVersion {
  version: number;
  stage: ConstructionStage;
  netCostRial: number;
  lines: ChangeCostEstimateLine[];
  savedAt: string;
  status: 'draft' | 'submitted' | 'approved';
}

export interface ChangeCostEstimate {
  id: string;
  projectId: string;
  decisionId?: string;
  title: string;
  baselineVersionId: string;
  revisedVersionId: string;
  catalogId: string;
  constructionStage: ConstructionStage;
  installedRatio: number; // 0..1 for in_progress stage
  lines: ChangeCostEstimateLine[];
  netCostRial: number;
  unresolvedItems: string[];
  isSamplePricing?: boolean;
  status: 'draft' | 'submitted' | 'approved';
  version: number;
  versions: ChangeCostEstimateVersion[];
  calculatedAt: string;
  updatedBy: string;
}

/* ================= SECTION 4 & 5: DELAY INVESTIGATION & USER ACTIVITY HISTORY ================= */

export type ActivitySource = 'server_observed' | 'browser_observed' | 'user_reported';

export interface UserActivityEvent {
  id: string;
  projectId?: string;
  userId: string;
  category: 'auth' | 'submission' | 'upload' | 'app_error' | 'connection' | 'outage_report';
  actionLabel: string;
  outcome: 'success' | 'failed' | 'unknown';
  source: ActivitySource;
  verificationStatus?: 'verified' | 'unknown';
  referenceType?: 'task' | 'report' | 'file' | 'invoice' | 'bim';
  referenceId?: string;
  detail: string;
  createdAt: string;
}

export interface DelayInvestigation {
  id: string;
  projectId: string;
  taskId: string;
  status: 'open' | 'confirmed';
  causeSummary: string;
  responsibleUserId?: string | null;
  isUnknownCause: boolean;
  aiSummary?: {
    summary: string;
    isUnknownCause: boolean;
    evidenceCitations: Array<{ sourceType: string; sourceId: string; label: string }>;
    generatedAt: string;
  };
  linkedActivityIds: string[];
  linkedReportIds?: string[];
  confirmedBy?: string;
  confirmedAt?: string;
  updatedAt: string;
}

/* ================= SETTINGS: LOCAL OLLAMA AI & APPEARANCE PREFERENCES ================= */

export type UiStyleId = 'classic_navy' | 'architectural_sand' | 'midnight_blueprint';

export type FontPairingId = 'sultan_nazanin' | 'nazanin_only' | 'vazirmatn_modern';

export interface UserAppearancePreferences {
  uiStyle: UiStyleId;
  fontSizePx: number; // 14..22
  fontPairing: FontPairingId;
  compactDensity: boolean;
}

export interface LocalOllamaModelInfo {
  name: string;
  sizeBytes?: number;
  parameterSize?: string;
  quantization?: string;
  family?: string;
  modifiedAt?: string;
}

export interface AiProviderSettings {
  provider: 'ollama_local' | 'gemini_cloud';
  ollamaBaseUrl: string;
  selectedModel: string;
  allowCloudFallback: boolean;
  lastCheckedAt?: string;
  lastDetectedModels?: LocalOllamaModelInfo[];
}

export interface DatabaseState {
  ganttV14?: Record<string, import('./ganttV14').V14Record>;
  scheduleHistory?: {projectId:string; version:number; capturedAt:string; tasks:Pick<Task,'id'|'title'>[]}[];
  users: User[];
  projects: Project[];
  teams: ProjectTeam[];
  memberships: ProjectMembership[];
  rolePermissions: ProjectRolePermissions[];
  projectInvitations?: import('./projectInvitations').ProjectInvitation[];
  designCases?: import('./designChangeTypes').DesignCase[];
  designDocumentPages?: import('./designChangeTypes').DesignDocumentPage[];
  designResponsibilityRules?: import('./designChangeTypes').ResponsibilityRule[];
  researchScenarios?: import('./designChangeTypes').ResearchScenario[];
  rubrics: DisciplineRubric[];
  skillAssessments: SkillAssessment[];
  scoreRevisions: ScoreRevisionRecord[];
  phases: ProjectPhase[];
  tasks: Task[];
  meetings: MeetingRecord[];
  chatChannels: ChatChannel[];
  chatMessages: ChatMessage[];
  reports: Report[];
  decisions: DecisionItem[];
  folders: ProjectFolder[];
  files: ProjectFile[];
  notifications: NotificationItem[];
  auditEvents: AuditEvent[];
  // New modules
  purchases: PurchaseRecord[];
  purchaseInvoices: PurchaseInvoice[];
  materialUsages: MaterialUsageRecord[];
  procurementDiscrepancies: ProcurementDiscrepancy[];
  bimVersions: BimModelVersion[];
  rateCatalogs: ScheduleOfRatesCatalog[];
  bimMappings: BimQuantityMapping[];
  costEstimates: ChangeCostEstimate[];
  delayInvestigations: DelayInvestigation[];
  activityEvents: UserActivityEvent[];
  // BIM Element Libraries & Survey Coordinate Systems per project
  bimLibraries?: Record<string, import('./bimLibrary').ProjectBimLibrary>;
  bimCoordinateSystems?: Record<string, import('./bimCoordinates').ProjectCoordinateSystem>;
  // Account appearance & local Ollama AI config
  aiSettings?: AiProviderSettings;
  userPreferences?: Record<string, UserAppearancePreferences>;
  // Internal persistence metadata (never returned to clients)
  schemaVersion?: number;
  internalSessionSecret?: string;
}
