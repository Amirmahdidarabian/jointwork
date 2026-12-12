import { canExecuteTask } from './rbac';
import { randomUUID } from 'node:crypto';
import { buildDecisionSchedulePreview, reviewDecisionAction } from './approvals';
import { tokenizePersian } from './constructionRag';
import {
  DESIGN_ITEM_KINDS,
  type DesignCase,
  type DesignCaseReview,
  type DesignDocumentPage,
  type ResearchLabel,
} from './designChangeTypes';
import { getUserMembership, hasProjectPermission } from './rbac';
import { isPortalRole } from './projectOrganization';
import type { DatabaseState, DecisionItem, ScheduleChangeSpec, Task } from './types';

export class DesignWorkflowError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function asText(input: unknown, max: number): string {
  return typeof input === 'string' ? input.trim().slice(0, max) : '';
}

export function requireText(input: unknown, max: number, message: string): string {
  const output = asText(input, max);
  if (!output) throw new DesignWorkflowError(message);
  return output;
}

export function asDate(input: unknown, endOfDay = false): string {
  const value = asText(input, 40);
  const actual = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+03:30` : value;
  const date = new Date(actual);
  if (!Number.isFinite(date.getTime())) throw new DesignWorkflowError('تاریخ واردشده معتبر نیست.');
  return date.toISOString();
}

export function projectDesignTasks(db: DatabaseState, projectId: string) {
  return db.tasks.filter((task) => task.projectId === projectId);
}

export function validDocumentPages(db: DatabaseState, projectId: string, referenceAt: string) {
  const latest = new Map<string, number>();
  const valid = (db.designDocumentPages ?? []).filter((page) => {
    if (page.projectId !== projectId || page.approvedAt > referenceAt ||
        page.availableFrom > referenceAt || page.effectiveFrom > referenceAt) return false;
    const file = db.files.find((entry) => entry.id === page.fileId && entry.projectId === projectId);
    if (!file?.versions.some((version) => version.version === page.version)) return false;
    latest.set(page.fileId, Math.max(latest.get(page.fileId) ?? 0, page.version));
    return true;
  });
  return valid.filter((page) => page.version === latest.get(page.fileId));
}

export function documentCitation(db: DatabaseState, page: DesignDocumentPage) {
  const file = db.files.find((entry) => entry.id === page.fileId);
  return `${file?.name || 'سند پروژه'} · نسخه ${page.version} · صفحه ${page.page}`;
}

export function searchDesignDocuments(db: DatabaseState, projectId: string, referenceAt: string, query: string) {
  const terms = [...new Set(tokenizePersian(query))].slice(0, 40);
  if (!terms.length) return [];
  return validDocumentPages(db, projectId, referenceAt)
    .map((page) => {
      const title = documentCitation(db, page);
      const words = new Set(tokenizePersian(`${title} ${page.text}`));
      return { ...page, citation: title, score: terms.filter((term) => words.has(term)).length };
    })
    .filter((page) => page.score > 0)
    .sort((a, b) => b.score - a.score || b.approvedAt.localeCompare(a.approvedAt) || a.id.localeCompare(b.id))
    .slice(0, 10);
}

export function suggestedTeams(db: DatabaseState, item: DesignCase) {
  const words = new Set(tokenizePersian(`${item.title} ${item.description} ${item.condition}`));
  const result = new Map<string, { teamId: string; required: boolean; reasons: string[] }>();
  for (const rule of db.designResponsibilityRules ?? []) {
    const terms = tokenizePersian(rule.keyword);
    if (rule.projectId !== item.projectId || !terms.length || !terms.every((term) => words.has(term))) continue;
    const previous = result.get(rule.teamId);
    result.set(rule.teamId, {
      teamId: rule.teamId,
      required: rule.required || Boolean(previous?.required),
      reasons: [...(previous?.reasons || []), rule.keyword],
    });
  }
  return [...result.values()];
}

export function suggestedTasks(db: DatabaseState, item: DesignCase) {
  const tokens = new Set(tokenizePersian(`${item.title} ${item.description} ${item.condition} ${item.evidence.map((source) => source.quote).join(' ')}`));
  return projectDesignTasks(db, item.projectId)
    .map((task) => ({
      taskId: task.id,
      matches: [...new Set(tokenizePersian(task.title))].filter((word) => tokens.has(word)),
    }))
    .filter((task) => task.matches.length)
    .sort((a, b) => b.matches.length - a.matches.length)
    .slice(0, 12);
}

export function recordCaseEvent(item: DesignCase, userId: string, action: string, note?: string) {
  const at = new Date().toISOString();
  item.updatedAt = at;
  item.history.push({ at, userId, action, note });
}

export function notifyCase(db: DatabaseState, item: DesignCase, recipients: string[], title: string) {
  for (const userId of [...new Set(recipients)]) {
    const role = getUserMembership(db, userId, item.projectId)?.projectRole;
    db.notifications.unshift({
      id: `ntf_${randomUUID()}`,
      projectId: item.projectId,
      userId,
      title,
      body: isPortalRole(role) && item.authorId !== userId ? item.sharedSummary || 'پرونده‌ای برای بررسی به شما ارجاع شد.' : item.title,
      linkHref: isPortalRole(role)
        ? `/projects/${item.projectId}/client#${item.id}`
        : `/projects/${item.projectId}/decisions/${item.id}`,
      category: 'decision',
      read: false,
      createdAt: new Date().toISOString(),
    });
  }
}

export function requiredOpinionsReady(reviews: DesignCaseReview[]) {
  return reviews.every((review) => !review.required || review.opinion === 'agree');
}

export function hasRequiredReviews(db: DatabaseState, item: DesignCase) {
  return requiredOpinionsReady(item.reviews) && suggestedTeams(db, item)
    .filter((team) => team.required)
    .every((team) => item.reviews.some((review) => review.teamId === team.teamId && review.opinion === 'agree'));
}

export function updateReviewStatus(item: DesignCase, db: DatabaseState) {
  if (!item.verifiedBy || (item.condition && !item.conditionResolution)) {
    item.status = 'needs_evidence';
  } else if (!hasRequiredReviews(db, item)) {
    const missing = suggestedTeams(db, item).some(team => team.required &&
      !item.reviews.some(r => r.teamId === team.teamId && r.reviewerId));
    item.status = missing ? 'awaiting_assignment' : 'in_review';
  } else if (item.clientId && item.clientResponse?.result !== 'approved') {
    item.status = 'client_review';
  } else {
    item.status = 'ready';
  }
}

function toDecision(item: DesignCase, id?: string): DecisionItem {
  const meeting = item.evidence.find((source) => source.type === 'meeting');
  return {
    id: id ?? `dec_${randomUUID()}`,
    projectId: item.projectId,
    code: item.id.slice(0, 12),
    title: item.title,
    reason: item.description || item.title,
    reportId: item.reportId,
    kind: item.kind === 'decision' ? 'decision' : 'change_request',
    impactType: item.scheduleSpec ? 'schedule' : item.impactType === 'schedule' ? 'design' : item.impactType || 'design',
    proposedEffectLabel: item.scheduleSpec ? 'تغییر مصوب برنامه' : 'بدون تغییر برنامه',
    sourceMeetingId: meeting?.meetingId,
    sourceSegmentId: meeting?.segmentId,
    affectedTaskId: item.scheduleSpec?.targetTaskId || item.taskLinks[0]?.taskId,
    proposedAssigneeId: item.assigneeId,
    status: 'pending_review',
    scheduleSpec: item.scheduleSpec,
    createdBy: item.authorId,
    createdAt: item.createdAt,
  };
}

export function readScheduleSpec(raw: { [k: string]: unknown }, tasks: Task[], linkedIds: string[]): ScheduleChangeSpec | undefined {
  const type = raw.operation;
  if (type === 'none') return undefined;
  if (type === 'add_task') {
    const title = requireText(raw.taskTitle, 180, 'عنوان فعالیت جدید را وارد کنید.');
    const days = Number(raw.days);
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new DesignWorkflowError('مدت فعالیت باید بین ۱ تا ۳۶۵ روز باشد.');
    return { kind: type, newTaskTitle: title, newTaskDurationDays: days, newTaskPredecessorIds: linkedIds };
  }
  if (type === 'extend_task' || type === 'shift_task') {
    const targetTaskId = requireText(raw.targetTaskId, 120, 'فعالیت هدف را مشخص کنید.');
    const task = tasks.find((entry) => entry.id === targetTaskId);
    const days = Number(raw.days);
    if (!task || !linkedIds.includes(targetTaskId) || !Number.isInteger(days) || !days || Math.abs(days) > 365) {
      throw new DesignWorkflowError('فعالیت هدف باید در فهرست پیوندها باشد و مقدار تغییر معتبر باشد.');
    }
    if (type === 'shift_task' && task.lockType && task.lockType !== 'none') {
      throw new DesignWorkflowError('تاریخ این فعالیت قفل است.');
    }
    if (type === 'extend_task' && task.durationDays + days < 1) {
      throw new DesignWorkflowError('مدت نهایی فعالیت باید دست‌کم یک روز باشد.');
    }
    return type === 'extend_task' ? { kind: type, targetTaskId, durationDeltaDays: days } : { kind: type, targetTaskId, shiftDays: days };
  }
  throw new DesignWorkflowError('نوع اثر زمانی معتبر نیست.');
}

export function refreshDesignPreview(db: DatabaseState, item: DesignCase) {
  item.preview = buildDecisionSchedulePreview(db, toDecision(item, 'preview')) ?? undefined;
  return item.preview;
}

export function approveDesignCase(db: DatabaseState, item: DesignCase, userId: string) {
  if (!hasProjectPermission(db, userId, item.projectId, 'approve_changes')) {
    throw new DesignWorkflowError('مجوز تصویب پرونده را ندارید.', 403);
  }
  if (item.status === 'approved') return;
  if (item.status !== 'ready' || !item.verifiedBy || !hasRequiredReviews(db, item) ||
      (item.condition && !item.conditionResolution) ||
      (item.clientId && item.clientResponse?.result !== 'approved')) {
    throw new DesignWorkflowError('تأیید شاهد، شرط و پاسخ‌های لازم را کامل کنید.', 409);
  }
  const project = db.projects.find((entry) => entry.id === item.projectId);
  if (!project) throw new DesignWorkflowError('پروژه یافت نشد.', 404);
  if ((item.taskLinks.length && item.linkedScheduleVersion !== project.scheduleVersion) ||
      (item.scheduleSpec && item.preview?.baseScheduleVersion !== project.scheduleVersion)) {
    throw new DesignWorkflowError('نسخهٔ گانت عوض شده است. پیوندها و پیش‌نمایش را دوباره ثبت کنید.', 409);
  }
  const tasks = projectDesignTasks(db, project.id);
  if (item.taskLinks.some((link) => !tasks.some((task) => task.id === link.taskId)) ||
      (item.assigneeId && !canExecuteTask(db, item.assigneeId, project.id))) {
    throw new DesignWorkflowError('فعالیت یا مسئول دیگر در پروژه در دسترس نیست.', 409);
  }
  if (item.scheduleSpec?.kind === 'add_task' && !item.assigneeId) {
    throw new DesignWorkflowError('برای فعالیت جدید مسئول اجرا را مشخص کنید.', 409);
  }
  if (item.scheduleSpec?.targetTaskId && !item.assigneeId) {
    const assigned = tasks.find(t => t.id === item.scheduleSpec?.targetTaskId)?.assigneeId;
    if (!assigned || !canExecuteTask(db,assigned,project.id)) throw new DesignWorkflowError('مسئول فعالیت را مشخص کنید.',409);
    item.assigneeId = assigned;
  }
  const decision = toDecision(item, `dec_${item.id}`);
  if (item.scheduleSpec) {
    db.decisions.unshift(decision);
    const result = reviewDecisionAction(db, {
      decisionId: decision.id,
      reviewerId: userId,
      action: 'approved',
      expectedScheduleVersion: item.preview!.baseScheduleVersion,
      assigneeId: item.assigneeId,
      idempotencyKey: item.id,
    });
    if (!result.ok) throw new DesignWorkflowError(result.error, result.status);
  } else {
    db.decisions.unshift({ ...decision, status: 'approved', reviewedBy: userId, reviewedAt: new Date().toISOString() });
    notifyCase(db, item, [item.authorId, ...(item.assigneeId ? [item.assigneeId] : [])], 'تصویب پرونده');
  }
  if (item.clientId && item.clientId !== item.authorId) notifyCase(db,item,[item.clientId],'تصویب نهایی پرونده');
  if (item.scheduleSpec && isPortalRole(getUserMembership(db,item.authorId,item.projectId)?.projectRole)) {
    notifyCase(db,item,[item.authorId],'تصویب نهایی پرونده');
  }
  item.decisionId = decision.id;
  item.status = 'approved';
  recordCaseEvent(item, userId, 'تصویب پرونده');
}

export function parseResearchLabel(
  raw: { [key: string]: unknown },
  choices: { evidenceIds: string[]; teamIds: string[]; taskIds: string[] }
): ResearchLabel {
  const kind = asText(raw.kind, 40);
  if (!Object.hasOwn(DESIGN_ITEM_KINDS, kind)) throw new DesignWorkflowError('نوع گفته معتبر نیست.');
  const evidenceId = asText(raw.evidenceId, 120);
  const ids = (value: unknown, allowed: string[]) => {
    if (!Array.isArray(value) || value.length > 50 || value.some((entry) => typeof entry !== 'string' || !allowed.includes(entry))) {
      throw new DesignWorkflowError('شناسه‌های برچسب باید از مجموعهٔ سناریو باشند.');
    }
    return [...new Set(value as string[])];
  };
  if (evidenceId && !choices.evidenceIds.includes(evidenceId)) throw new DesignWorkflowError('شناسهٔ شاهد در سناریو موجود نیست.');
  return { kind: kind as ResearchLabel['kind'], evidenceId, teams: ids(raw.teams, choices.teamIds), tasks: ids(raw.tasks, choices.taskIds) };
}

export function compareResearchLabels(reference: ResearchLabel, output: ResearchLabel) {
  const compare = (expected: string[], observed: string[]) => {
    const hits = observed.filter((value) => expected.includes(value)).length;
    const precision = observed.length ? hits / observed.length : Number(!expected.length);
    const recall = expected.length ? hits / expected.length : Number(!observed.length);
    return {
      precision,
      recall,
      f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0,
      extra: observed.filter((value) => !expected.includes(value)),
      missed: expected.filter((value) => !observed.includes(value)),
    };
  };
  return {
    kindCorrect: output.kind === reference.kind,
    evidenceCorrect: output.evidenceId === reference.evidenceId,
    teams: compare(reference.teams, output.teams),
    tasks: compare(reference.tasks, output.tasks),
  };
}
