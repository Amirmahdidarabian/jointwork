import { readDatabaseAsync } from '@/lib/db';
import { canExecuteTask, canReadVersion } from '@/lib/rbac';
import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { AIProviderError, extractDesignDrafts } from '@/lib/ai';
import { requireAuth } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import {
  approveDesignCase,
  asDate,
  asText,
  DesignWorkflowError,
  documentCitation,
  notifyCase,
  projectDesignTasks,
  readScheduleSpec,
  recordCaseEvent,
  refreshDesignPreview,
  hasRequiredReviews,
  requireText,
  searchDesignDocuments,
  suggestedTasks,
  suggestedTeams,
  updateReviewStatus,
  validDocumentPages,
} from '@/lib/designChanges';
import {
  DESIGN_ITEM_KINDS,
  SPECIALIST_OPINIONS,
  type DesignCase,
  type DesignCaseReview,
  type DesignEvidence,
  type DesignItemKind,
  type SpecialistOpinion,
} from '@/lib/designChangeTypes';
import { isPortalRole } from '@/lib/projectOrganization';
import { getUserMembership, hasProjectPermission } from '@/lib/rbac';
import type { DatabaseState } from '@/lib/types';

function projectAccess(db: DatabaseState, projectId: string, userId: string) {
  const project = db.projects.find((item) => item.id === projectId);
  const role = getUserMembership(db, userId, projectId)?.projectRole;
  if (!project || (!isPortalRole(role) && !hasProjectPermission(db, userId, projectId, 'view_project'))) {
    throw new DesignWorkflowError('پروژه در دسترس نیست.', 403);
  }
  return {
    project,
    role,
    internal: !isPortalRole(role),
    canApprove: hasProjectPermission(db, userId, projectId, 'approve_changes'),
    canFiles: hasProjectPermission(db, userId, projectId, 'manage_files'),
    canMeetings: hasProjectPermission(db, userId, projectId, 'access_meetings'),
  };
}

function caseVisible(item: DesignCase, userId: string, internal: boolean, canApprove = false) {
  return canApprove || item.authorId === userId || item.assigneeId === userId ||
    item.clientId === userId || item.reviews.some((review) => (review.reviewerId === userId || review.delegatedToId === userId)) ||
    (internal && item.status === 'approved');
}

function portalCase(db: DatabaseState, item: DesignCase, userId: string) {
  return {
    id: item.id,
    title: item.authorId === userId ? item.title : 'پروندهٔ ارجاع‌شده',
    summary: item.sharedSummary || (item.authorId === userId ? item.description : ''),
    status: item.status,
    updatedAt: item.updatedAt,
    client: item.clientId === userId,
    author: item.authorId === userId,
    clientResponse: item.clientId === userId ? item.clientResponse : undefined,
    reviews: item.reviews.filter((review) => (review.reviewerId === userId || review.delegatedToId === userId)),
    teammates: Object.fromEntries(item.reviews.filter((review) => review.reviewerId === userId).map((review) => [
      review.teamId, db.memberships.filter((member) =>
        member.projectId === item.projectId && member.teamId === review.teamId && member.projectRole !== 'client' && member.userId !== userId
      ).map((member) => ({ id: member.userId, label: db.users.find((entry) => entry.id === member.userId)?.fullName || 'عضو تیم' })),
    ])),
  };
}

function handleError(error: unknown) {
  if (error instanceof DesignWorkflowError || error instanceof AIProviderError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error('Design change workflow failed', error instanceof Error ? error.name : 'unknown');
  return NextResponse.json({ error: 'عملیات پرونده انجام نشد. دوباره تلاش کنید.' }, { status: 500 });
}

function listCase(
  db: DatabaseState, projectId: string, caseId: string, userId: string, internal: boolean, canApprove: boolean
) {
  const items = (db.designCases ?? []).filter((item) => item.projectId === projectId &&
    (!caseId || item.id === caseId) && caseVisible(item, userId, internal, canApprove));
  if (caseId && !items.length) throw new DesignWorkflowError('پرونده در دسترس نیست.', 404);
  return items;
}

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  try {
    const projectId = req.nextUrl.searchParams.get('projectId') || '';
    const caseId = req.nextUrl.searchParams.get('caseId') || '';
    const access = projectAccess(auth.db, projectId, auth.user.id);
    const cases = listCase(auth.db, projectId, caseId, auth.user.id, access.internal, access.canApprove);
    if (!access.internal) {
      return NextResponse.json({
        project: { id: projectId, title: access.project.title },
        role: access.role,
        cases: cases.map((item) => portalCase(auth.db, item, auth.user.id)),
      });
    }
    const readable = (fileId:string, version:number) => canReadVersion(auth.db,auth.user.id,projectId,fileId,version);
    const redact = (item:DesignCase) => ({...item, evidence: item.evidence.filter(e =>
      e.type === 'meeting' ? access.canMeetings : e.type !== 'document' || readable(e.fileId, e.version))});
    const selected = caseId ? cases[0] : undefined;
    const query = asText(req.nextUrl.searchParams.get('q'), 200) || selected?.title;
    return NextResponse.json({
      project: { id: projectId, title: access.project.title, scheduleVersion: access.project.scheduleVersion },
      cases: cases.map(redact),
      references: selected && query ? searchDesignDocuments(auth.db, projectId, selected.referenceAt, query)
        .filter(p => readable(p.fileId, p.version)) : [],
      recommendations: selected ? {teams:suggestedTeams(auth.db, selected), tasks:suggestedTasks(auth.db, redact(selected))} : undefined,
      pages: access.canFiles
        ? (auth.db.designDocumentPages ?? []).filter((page) => page.projectId === projectId).map((entry) => {
            const page: Partial<typeof entry> = {...entry};
            delete page.text;
            return { ...page, citation: documentCitation(auth.db, entry) };
          })
        : [],
      rules: (auth.db.designResponsibilityRules ?? []).filter((rule) => rule.projectId === projectId),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new DesignWorkflowError('درخواست نامعتبر است.');
    const projectId = requireText(body.projectId, 120, 'پروژه را مشخص کنید.');
    const { action } = body;
    if (action === 'extract') {
      const access = projectAccess(auth.db, projectId, auth.user.id);
      if (!access.canMeetings) throw new DesignWorkflowError('به صوت و متن جلسه دسترسی ندارید.', 403);
      const meeting = auth.db.meetings.find((item) => item.projectId === projectId && item.id === body.meetingId);
      if (!meeting?.transcriptSegments.length) throw new DesignWorkflowError('متن جلسه آماده نیست.');
      const offset = Number(body.offset ?? 0);
      if (!Number.isInteger(offset) || offset < 0 || offset >= meeting.transcriptSegments.length) {
        throw new DesignWorkflowError('بخش انتخاب‌شدهٔ جلسه معتبر نیست.');
      }
      const segments = meeting.transcriptSegments.slice(offset, offset + 24).map((segment) =>
        ({ ...segment, text: segment.text.slice(0, 700) }));
      const generated = await extractDesignDrafts(segments, auth.db.aiSettings) as { items?: unknown };
      const candidates = (Array.isArray(generated?.items) ? generated.items : []).slice(0, 24).flatMap((entry) => {
        const segment = segments.find((item) => item.id === entry?.segmentId);
        const kind = asText(entry?.kind, 50);
        const title = asText(entry?.title, 150);
        if (!segment || !title || !Object.hasOwn(DESIGN_ITEM_KINDS, kind)) return [];
        return [{ segmentId: segment.id, title, kind, condition: asText(entry.condition, 500) }];
      });
      return NextResponse.json({ candidates, nextOffset: offset + 24 < meeting.transcriptSegments.length ? offset + 24 : null });
    }
    const result = await mutateDatabase((db) => {
      const access = projectAccess(db, projectId, auth.user.id);
      const now = new Date().toISOString();
      if (action === 'index_page') {
        if (!access.canFiles || !access.canApprove) throw new DesignWorkflowError('ثبت نسخهٔ معتبر نیاز به مجوز مدیریت اسناد و تأیید دارد.', 403);
        const file = db.files.find((item) => item.projectId === projectId && item.id === body.fileId);
        const version = file?.versions.find((item) => item.version === Number(body.version));
        const page = Number(body.page);
        if (!file || !version || !Number.isInteger(page) || page < 1 || page > 50000) {
          throw new DesignWorkflowError('نسخهٔ سند یا شمارهٔ صفحه معتبر نیست.');
        }
        const approvedAt = asDate(body.approvedAt);
        const effectiveFrom = asDate(body.effectiveFrom || body.approvedAt);
        const availableFrom = body.availableFrom ? asDate(body.availableFrom) : version.uploadedAt;
        if (approvedAt > now || availableFrom > now) throw new DesignWorkflowError('تاریخ انتشار و تصویب نمی‌تواند در آینده باشد.');
        const text = requireText(body.text, 10000, 'متن صفحه را وارد کنید.');
        const pages = db.designDocumentPages ??= [];
        const similar = pages.filter((candidate) => candidate.fileId === file.id && candidate.version === version.version);
        if (similar.some((item) => item.approvedAt !== approvedAt || item.effectiveFrom !== effectiveFrom || item.availableFrom !== availableFrom)) {
          throw new DesignWorkflowError('تاریخ‌های همهٔ صفحه‌های یک نسخه باید یکسان باشند.', 409);
        }
        if (similar.some((item) => item.page === page)) {
          throw new DesignWorkflowError('این صفحه ثبت شده است. برای حفظ شواهد، اصلاح سند را به‌عنوان نسخهٔ تازه وارد کنید.', 409);
        }
        pages.push({ id: `doc_${randomUUID()}`, projectId, fileId: file.id, version: version.version, page, text,
          approvedAt, effectiveFrom, availableFrom, registeredAt: now, registeredBy: auth.user.id });
        return { ok: true };
      }
      if (action === 'save_rule') {
        if (!access.canApprove) throw new DesignWorkflowError('مجوز ویرایش جدول مسئولیت را ندارید.', 403);
        const team = db.teams.find((entry) => entry.projectId === projectId && entry.id === body.teamId);
        if (!team) throw new DesignWorkflowError('تیم متعلق به پروژه نیست.');
        const keyword = requireText(body.keyword, 100, 'موضوع یا کلیدواژه را ثبت کنید.');
        const rules = db.designResponsibilityRules ??= [];
        const rule = rules.find((entry) => entry.projectId === projectId && entry.teamId === team.id && entry.keyword === keyword);
        if (rule) rule.required = (body.required === true || body.required === 'true');
        else rules.push({ id: randomUUID(), projectId, teamId: team.id, keyword, required: (body.required === true || body.required === 'true') });
        return { ok: true };
      }
      if (action === 'remove_rule') {
        if (!access.canApprove) throw new DesignWorkflowError('مجوز ویرایش جدول مسئولیت را ندارید.', 403);
        db.designResponsibilityRules = db.designResponsibilityRules?.filter((rule) => rule.id !== body.ruleId || rule.projectId !== projectId);
        return { ok: true };
      }
      if (action === 'create') {
        if (!access.internal && access.role !== 'client') throw new DesignWorkflowError('این نقش مجوز ثبت درخواست ندارد.', 403);
        const title = requireText(body.title, 150, 'عنوان درخواست را وارد کنید.');
        const kind = access.role === 'client' ? 'change_request' : asText(body.kind, 40);
        if (!Object.hasOwn(DESIGN_ITEM_KINDS, kind)) throw new DesignWorkflowError('نوع گفته را انتخاب کنید.');
        const description = requireText(body.description, 3000, 'شرح یا متن درخواست را وارد کنید.');
        const evidence: DesignEvidence[] = [];
        let referenceAt = now;
        const report = access.internal && body.reportId
          ? db.reports.find(r => r.id === body.reportId && r.projectId === projectId) : undefined;
        const message = access.internal && body.messageId
          ? db.chatMessages.find(m => m.id === body.messageId && m.projectId === projectId &&
              db.chatChannels.some(c => c.id === m.channelId && c.participantIds.includes(auth.user.id))) : undefined;
        if (body.reportId && (!report || report.version !== body.reportVersion)) {
          throw new DesignWorkflowError('نسخهٔ گزارش تغییر کرده یا در دسترس نیست. گزارش را دوباره باز کنید.', 409);
        }
        if (body.messageId && !message?.text) throw new DesignWorkflowError('پیام در دسترس نیست.', 403);
        if (message?.text) {
          referenceAt = message.createdAt;
          evidence.push({type: 'request', authorId: message.senderId, quote: message.text});
        } else if (report) {
          referenceAt = report.updatedAt || report.createdAt;
          evidence.push({type: 'request', authorId: report.authorId, quote: report.summary || report.title});
          const meeting = access.canMeetings && db.meetings.find(m => m.id === report.sourceMeetingId && m.projectId === projectId);
          if (meeting) {
            const segment = meeting.transcriptSegments.find(s => s.id === report.sourceSegmentId);
            if (segment) evidence.push({type: 'meeting', meetingId: meeting.id, segmentId: segment.id,
              startSec: segment.startSec, endSec: segment.endSec, quote: segment.text});
          }
        } else if (body.meetingId || body.segmentId) {
          if (!access.canMeetings) throw new DesignWorkflowError('به متن جلسه دسترسی ندارید.', 403);
          const meeting = db.meetings.find((entry) => entry.id === body.meetingId && entry.projectId === projectId);
          const segment = meeting?.transcriptSegments.find((entry) => entry.id === body.segmentId);
          if (!meeting || !segment || !segment.text.trim()) throw new DesignWorkflowError('قطعهٔ شاهد جلسه معتبر نیست.');
          referenceAt = asDate(meeting.recordedAt);
          evidence.push({ type: 'meeting', meetingId: meeting.id, segmentId: segment.id, startSec: segment.startSec,
            endSec: segment.endSec, quote: segment.text });
        } else if (access.role === 'client' || body.source === 'request') {
          evidence.push({ type: 'request', authorId: auth.user.id, quote: description });
        }
        const condition = asText(body.condition, 600);
        if (kind === 'conditional' && !condition) throw new DesignWorkflowError('شرط گفته را ثبت کنید.');
        const item: DesignCase = { id: `chg_${randomUUID()}`, projectId, authorId: auth.user.id, title, description,
          kind: kind as DesignItemKind, condition, referenceAt, evidence, status: 'draft', reviews: [], taskLinks: [],
          sharedSummary: access.role === 'client' ? description : undefined,
          createdAt: now, updatedAt: now, history: [] };
        item.reportId = report?.id;
        item.reportVersion = report?.version;
        item.messageId = message?.id;
        item.location = asText(body.location, 200);
        if (access.internal && ['schedule','cost','design','coordination'].includes(body.impactType)) {
          item.impactType = body.impactType;
          if (item.impactType === 'schedule') {
            const target = asText(body.targetTaskId, 120);
            const assignee = asText(body.assigneeId, 120);
            if (assignee && !canExecuteTask(db, assignee, projectId)) throw new DesignWorkflowError('مجری در این پروژه مجاز نیست.');
            item.assigneeId = assignee || undefined;
            item.taskLinks = target ? [{ taskId: target, reason: description.slice(0,450) }] : [];
            item.scheduleSpec = readScheduleSpec({operation: target ? 'extend_task' : 'add_task',
              days: body.days, targetTaskId: target, taskTitle: title}, projectDesignTasks(db, projectId), target ? [target] : []);
            item.linkedScheduleVersion = access.project.scheduleVersion;
            refreshDesignPreview(db, item);
          }
        }
        recordCaseEvent(item, auth.user.id, 'ثبت پیش‌نویس');
        (db.designCases ??= []).unshift(item);
        if (auth.user.id !== access.project.managerId) notifyCase(db, item, [access.project.managerId],
          access.role === 'client' ? 'درخواست جدید کارفرما' : 'درخواست جدید برای بررسی');
        return { id: item.id };
      }

      const item = listCase(db, projectId, requireText(body.caseId, 120, 'پرونده را مشخص کنید.'), auth.user.id,
        access.internal, access.canApprove)[0];
      if (action === 'approve' && item.status === 'approved' && access.canApprove) return { ok: true };
      if (item.status === 'approved' || item.status === 'rejected') throw new DesignWorkflowError('رسیدگی این پرونده بسته شده است.', 409);
      if (action === 'revise') {
        if (item.authorId !== auth.user.id && !access.canApprove) throw new DesignWorkflowError('ویرایش در اختیار ثبت‌کننده یا مدیر است.', 403);
        if (!['draft', 'needs_evidence', 'revision'].includes(item.status) || item.clientId) {
          throw new DesignWorkflowError('مدیر ابتدا باید پرونده را برای اصلاح بازگرداند.', 409);
        }
        item.title = requireText(body.title, 150, 'عنوان را وارد کنید.');
        item.description = requireText(body.description, 3000, 'شرح را وارد کنید.');
        item.condition = asText(body.condition, 600);
        if (item.kind === 'conditional' && !item.condition) throw new DesignWorkflowError('شرط گفته را وارد کنید.');
        const request = item.evidence.find((entry) => entry.type === 'request' && entry.authorId === auth.user.id);
        if (request && !item.messageId && !item.reportId) request.quote = item.description;
        if (access.role === 'client') item.sharedSummary = item.description;
        item.verifiedBy = undefined;
        item.verifiedAt = undefined;
        item.conditionResolution = undefined;
        item.reviews = item.reviews.map(({teamId, reviewerId, delegatedToId, required}) => ({teamId, reviewerId, delegatedToId, required}));
        updateReviewStatus(item, db);
        recordCaseEvent(item, auth.user.id, 'ویرایش شرح یا شرط');
        return { ok: true };
      }
      if (action === 'delegate_review' || action === 'member_note') {
        const review = item.reviews.find((entry) => entry.teamId === body.teamId);
        const member = getUserMembership(db, auth.user.id, projectId);
        if (!review || !member || member.teamId !== review.teamId || item.clientId) {
          throw new DesignWorkflowError('بررسی تیم در این مرحله در دسترس نیست.', 403);
        }
        if (action === 'delegate_review') {
          const delegate = getUserMembership(db, body.memberId, projectId);
          if (review.reviewerId !== auth.user.id || !delegate || delegate.projectRole === 'client' || delegate.teamId !== review.teamId || delegate.userId === auth.user.id) {
            throw new DesignWorkflowError('مسئول بررسی فقط می‌تواند به عضو دیگری از همین تیم ارجاع دهد.', 403);
          }
          review.delegatedToId = delegate.userId;
          review.memberNote = undefined;
          review.opinion = undefined;
          review.note = undefined;
          review.respondedAt = undefined;
          updateReviewStatus(item, db);
          recordCaseEvent(item, auth.user.id, 'تخصیص بررسی درون تیم');
          notifyCase(db, item, [delegate.userId], 'بررسی محول‌شده از سرپرست تیم');
        } else {
          if (review.delegatedToId !== auth.user.id) throw new DesignWorkflowError('این بررسی به شما محول نشده است.', 403);
          review.memberNote = requireText(body.note, 1200, 'نتیجهٔ بررسی را بنویسید.');
          recordCaseEvent(item, auth.user.id, 'ارسال نتیجه به سرپرست تیم', review.memberNote);
          notifyCase(db, item, [review.reviewerId], 'نتیجهٔ بررسی عضو تیم آماده است');
        }
        return { ok: true };
      }
      if (action === 'opinion') {
        const review = item.reviews.find((entry) => entry.teamId === body.teamId && entry.reviewerId === auth.user.id);
        const opinion = asText(body.opinion, 40);
        if (!review || (review.delegatedToId && !review.memberNote) || !Object.hasOwn(SPECIALIST_OPINIONS, opinion)) {
          throw new DesignWorkflowError('ثبت نظر تخصصی در اختیار مسئول همان ارجاع است.', 403);
        }
        if (item.clientId) throw new DesignWorkflowError('مدیر باید پرونده را از مرحلهٔ تأیید کارفرما برگرداند.', 409);
        if (getUserMembership(db, auth.user.id, projectId)?.teamId !== review.teamId) {
          throw new DesignWorkflowError('عضویت مسئول بررسی در تیم تغییر کرده است.', 409);
        }
        review.note = requireText(body.note, 1200, 'خلاصهٔ نظر تخصصی را ثبت کنید.');
        review.opinion = opinion as SpecialistOpinion;
        review.respondedAt = now;
        recordCaseEvent(item, auth.user.id, 'ثبت نظر تخصصی', review.note);
        updateReviewStatus(item, db);
        notifyCase(db, item, [access.project.managerId], 'نظر تخصصی پرونده ثبت شد');
        return { ok: true };
      }
      if (action === 'client_response') {
        if (access.role !== 'client' || item.clientId !== auth.user.id || item.status !== 'client_review') {
          throw new DesignWorkflowError('این درخواست برای تأیید به شما ارجاع نشده است.', 403);
        }
        const result = body.result;
        if (result !== 'approved' && result !== 'rejected' && result !== 'revision') throw new DesignWorkflowError('نتیجهٔ بررسی معتبر نیست.');
        const note = result === 'approved' ? asText(body.note, 1200) : requireText(body.note, 1200, 'دلیل تصمیم را ثبت کنید.');
        item.clientResponse = { result, note, at: now };
        if (result === 'approved') updateReviewStatus(item, db);
        else item.status = 'revision';
        recordCaseEvent(item, auth.user.id, 'ثبت نظر کارفرما', note);
        notifyCase(db, item, [access.project.managerId], 'پاسخ کارفرما به پرونده');
        return { ok: true };
      }
      if (!access.canApprove) throw new DesignWorkflowError('این عملیات برای مدیر مجاز پروژه است.', 403);
      if (item.clientId && !['approve', 'return', 'reject'].includes(action)) {
        throw new DesignWorkflowError('برای ویرایش، ابتدا پرونده را از کارفرما برگردانید.', 409);
      }
      if (action === 'verify') {
        if (!item.evidence.length || (item.evidence.some((entry) => entry.type === 'meeting') && !access.canMeetings)) {
          throw new DesignWorkflowError('برای تأیید، ابتدا یک شاهد قابل بررسی ثبت کنید.');
        }
        item.conditionResolution = asText(body.conditionResolution, 1400);
        item.verifiedBy = auth.user.id;
        item.verifiedAt = now;
        updateReviewStatus(item, db);
        recordCaseEvent(item, auth.user.id, 'بازبینی و تأیید شاهد', item.conditionResolution);
      } else if (action === 'attach_document') {
        const page = validDocumentPages(db, projectId, item.referenceAt).find((entry) => entry.id === body.pageId);
        if (!page) throw new DesignWorkflowError('نسخهٔ سند در تاریخ تصمیم معتبر نیست.');
        const quote = requireText(body.quote, 1400, 'عبارت دقیق شاهد را از متن صفحه وارد کنید.');
        if (!page.text.includes(quote)) throw new DesignWorkflowError('عبارت شاهد باید عیناً در متن صفحه باشد.');
        if (!item.evidence.some((entry) => entry.type === 'document' && entry.pageId === page.id && entry.quote === quote)) {
          item.evidence.push({ type: 'document', pageId: page.id, fileId: page.fileId, version: page.version,
            page: page.page, quote });
          item.verifiedBy = undefined;
          item.verifiedAt = undefined;
          updateReviewStatus(item, db);
          recordCaseEvent(item, auth.user.id, 'افزودن شاهد نسخه‌دار', documentCitation(db, page));
        }
      } else if (action === 'remove_document') {
        const source = item.evidence.find((entry) => entry.type === 'document' &&
          entry.pageId === body.pageId && entry.quote === body.quote);
        if (!source) throw new DesignWorkflowError('شاهد سند در این پرونده یافت نشد.', 404);
        item.evidence = item.evidence.filter((entry) => entry !== source);
        item.verifiedBy = undefined;
        item.verifiedAt = undefined;
        updateReviewStatus(item, db);
        recordCaseEvent(item, auth.user.id, 'حذف شاهد سند', source.quote);
      } else if (action === 'assign_review') {
        const team = db.teams.find((entry) => entry.id === body.teamId && entry.projectId === projectId);
        const member = getUserMembership(db, body.reviewerId, projectId);
        if (!team || !member || member.teamId !== team.id || member.projectRole === 'client') {
          throw new DesignWorkflowError('مسئول بررسی باید عضو همان تیم در پروژه باشد.');
        }
        const summary = asText(body.sharedSummary, 3000);
        if (isPortalRole(member.projectRole) && !summary && !item.sharedSummary) {
          throw new DesignWorkflowError('برای همکار بیرونی خلاصهٔ قابل اشتراک را ثبت کنید.');
        }
        if (summary) item.sharedSummary = summary;
        const review: DesignCaseReview = { teamId: team.id, reviewerId: member.userId, required: (body.required === true || body.required === 'true') };
        const index = item.reviews.findIndex((entry) => entry.teamId === team.id);
        if (index >= 0) item.reviews[index] = review;
        else item.reviews.push(review);
        updateReviewStatus(item, db);
        recordCaseEvent(item, auth.user.id, 'ارجاع برای نظر تخصصی', team.name);
        notifyCase(db, item, [review.reviewerId], 'درخواست نظر تخصصی');
      } else if (action === 'save_schedule') {
        if (body.scheduleVersion !== access.project.scheduleVersion) throw new DesignWorkflowError('نسخهٔ گانت عوض شده است.', 409);
        const tasks = projectDesignTasks(db, projectId);
        if (!Array.isArray(body.links) || body.links.length > 40) throw new DesignWorkflowError('فهرست پیوندها معتبر نیست.');
        const links = new Map<string, string>();
        for (const link of body.links) {
          const id = asText(link?.taskId, 120);
          if (!tasks.some((entry) => entry.id === id)) throw new DesignWorkflowError('فعالیت انتخاب‌شده متعلق به پروژه نیست.');
          links.set(id, requireText(link?.reason, 450, 'برای هر پیوند دلیل بنویسید.'));
        }
        const assignee = asText(body.assigneeId, 120);
        if (assignee && !canExecuteTask(db, assignee, projectId)) {
          throw new DesignWorkflowError('مسئول اجرا باید عضو داخلی پروژه باشد.');
        }
        const spec = readScheduleSpec(body, tasks, [...links.keys()]);
        if (spec?.kind === 'add_task' && !assignee) throw new DesignWorkflowError('برای فعالیت جدید مسئول اجرا را انتخاب کنید.');
        item.taskLinks = [...links].map(([taskId, reason]) => ({ taskId, reason }));
        item.linkedScheduleVersion = access.project.scheduleVersion;
        item.assigneeId = assignee || tasks.find(t => t.id === spec?.targetTaskId)?.assigneeId || undefined;
        item.scheduleSpec = spec;
        refreshDesignPreview(db, item);
        recordCaseEvent(item, auth.user.id, 'ثبت پیوند فعالیت‌ها و پیش‌نمایش', `نسخه ${access.project.scheduleVersion}`);
      } else if (action === 'link_bim') {
        const version = db.bimVersions.find((entry) => entry.projectId === projectId && entry.id === body.versionId);
        if (!version || !version.elements.some((entry) => entry.globalId === body.elementId)) {
          throw new DesignWorkflowError('عنصر در نسخهٔ انتخاب‌شدهٔ مدل پیدا نشد.');
        }
        item.bimLink = { versionId: version.id, elementId: body.elementId };
        recordCaseEvent(item, auth.user.id, 'پیوند عنصر BIM', item.bimLink.elementId);
      } else if (action === 'request_client') {
        if (!item.verifiedBy || (item.condition && !item.conditionResolution) || !hasRequiredReviews(db, item)) {
          throw new DesignWorkflowError('شاهد و نظرهای لازم را قبل از ارسال به کارفرما کامل کنید.');
        }
        if (item.scheduleSpec && !item.assigneeId && !db.tasks.some(t => t.projectId === projectId &&
          t.id === item.scheduleSpec?.targetTaskId && t.assigneeId && canExecuteTask(db,t.assigneeId,projectId))) {
          throw new DesignWorkflowError('مسئول اجرا را پیش از ارجاع تعیین کنید.');
        }
        const client = getUserMembership(db, body.clientId, projectId);
        if (!client || client.projectRole !== 'client') throw new DesignWorkflowError('کارفرمای مجاز این پروژه را انتخاب کنید.');
        item.sharedSummary = requireText(body.sharedSummary, 3000, 'خلاصهٔ قابل اشتراک با کارفرما را وارد کنید.');
        item.clientId = client.userId;
        item.clientResponse = undefined;
        updateReviewStatus(item, db);
        recordCaseEvent(item, auth.user.id, 'ارسال برای تأیید کارفرما');
        notifyCase(db, item, [client.userId], 'درخواست تصمیم کارفرما');
      } else if (action === 'return' || action === 'reject') {
        const note = requireText(body.note, 1200, 'دلیل بازگشت یا رد را ثبت کنید.');
        item.status = action === 'reject' ? 'rejected' : 'revision';
        if (action === 'return') {
          item.clientId = undefined;
          item.clientResponse = undefined;
          item.verifiedBy = undefined;
          item.verifiedAt = undefined;
        }
        recordCaseEvent(item, auth.user.id, action === 'reject' ? 'رد پرونده' : 'برگشت برای اصلاح', note);
        notifyCase(db, item, [item.authorId], 'نتیجهٔ رسیدگی به پرونده');
      } else if (action === 'approve') {
        approveDesignCase(db, item, auth.user.id);
      } else {
        throw new DesignWorkflowError('عملیات پرونده شناخته نشد.');
      }
      return { ok: true };
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleError(error);
  }
}
