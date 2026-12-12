import type { BimModelVersion, ScheduleChangeSpec, ScheduleImpactPreview, Task } from './types';

export const DESIGN_ITEM_KINDS = {
  request: 'خواسته',
  conditional: 'پیشنهاد مشروط',
  decision: 'تصمیم',
  commitment: 'تعهد',
  action: 'اقدام',
  change_request: 'درخواست تغییر',
} as const;

export type DesignItemKind = keyof typeof DESIGN_ITEM_KINDS;
export type DesignCaseStatus = 'draft' | 'needs_evidence' | 'awaiting_assignment' | 'in_review' | 'client_review' | 'ready' | 'approved' | 'rejected' | 'revision';
export type SpecialistOpinion = 'agree' | 'conditional' | 'disagree' | 'information_needed';

export const DESIGN_CASE_STATUSES: Record<DesignCaseStatus, string> = {
  draft: 'پیش‌نویس',
  needs_evidence: 'نیازمند رفع ابهام',
  awaiting_assignment: 'منتظر ارجاع مدیر',
  in_review: 'بررسی تخصصی',
  client_review: 'در انتظار کارفرما',
  ready: 'آمادهٔ تصویب',
  approved: 'تصویب شده',
  rejected: 'ردشده',
  revision: 'نیازمند اصلاح',
};

export const SPECIALIST_OPINIONS: Record<SpecialistOpinion, string> = {
  agree: 'موافق',
  conditional: 'موافق با شرط',
  disagree: 'مخالف',
  information_needed: 'نیاز به اطلاعات بیشتر',
};

export type DesignEvidence =
  | { type: 'meeting'; meetingId: string; segmentId: string; startSec: number; endSec: number; quote: string }
  | { type: 'document'; pageId: string; fileId: string; version: number; page: number; quote: string }
  | { type: 'request'; authorId: string; quote: string };

export interface DesignDocumentPage {
  id: string;
  projectId: string;
  fileId: string;
  version: number;
  page: number;
  text: string;
  approvedAt: string;
  effectiveFrom: string;
  availableFrom: string;
  registeredBy: string;
  registeredAt: string;
}

export interface ResponsibilityRule {
  id: string;
  projectId: string;
  keyword: string;
  teamId: string;
  required: boolean;
}

export interface DesignCaseReview {
  teamId: string;
  reviewerId: string;
  delegatedToId?: string;
  memberNote?: string;
  required: boolean;
  opinion?: SpecialistOpinion;
  note?: string;
  respondedAt?: string;
}

export interface DesignTaskLink {
  taskId: string;
  reason: string;
}

export interface DesignCase {
  id: string;
  projectId: string;
  authorId: string;
  title: string;
  description: string;
  kind: DesignItemKind;
  condition: string;
  conditionResolution?: string;
  referenceAt: string;
  evidence: DesignEvidence[];
  verifiedBy?: string;
  verifiedAt?: string;
  status: DesignCaseStatus;
  reviews: DesignCaseReview[];
  taskLinks: DesignTaskLink[];
  linkedScheduleVersion?: number;
  reportId?: string;
  reportVersion?: number;
  messageId?: string;
  location?: string;
  impactType?: import('./types').DecisionImpactType;
  bimLink?: { versionId: BimModelVersion['id']; elementId: string };
  scheduleSpec?: ScheduleChangeSpec;
  preview?: ScheduleImpactPreview;
  decisionId?: string;
  assigneeId?: string;
  clientId?: string;
  sharedSummary?: string;
  clientResponse?: { result: 'approved' | 'rejected' | 'revision'; note: string; at: string };
  createdAt: string;
  updatedAt: string;
  history: { at: string; userId: string; action: string; note?: string }[];
}

export interface ResearchLabel {
  kind: DesignItemKind;
  evidenceId: string;
  teams: string[];
  tasks: string[];
}

export interface ResearchRun {
  mode: 'with_retrieval' | 'without_retrieval';
  provider: string;
  model: string;
  output: ResearchLabel;
  elapsedMs: number;
  createdAt: string;
}

export interface ResearchScenario {
  id: string;
  projectId: string;
  authorId: string;
  title: string;
  input: string;
  referenceAt: string;
  scheduleVersion: number;
  candidates: { teams: { id: string; label: string }[]; tasks: Pick<Task, 'id' | 'title'>[] };
  documents: { id: string; citation: string; text: string }[];
  reviewerIds: string[];
  annotations: { userId: string; label: ResearchLabel; at: string }[];
  reference?: ResearchLabel;
  runs: ResearchRun[];
  observations: { subject: string; mode: 'usual' | 'assisted'; order: number; elapsedSec: number; corrections: number }[];
  createdAt: string;
}
