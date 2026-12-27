import { readDatabaseAsync } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireProjectAccess } from '@/lib/auth';
import { mutateDatabase, readUploadedBuffer } from '@/lib/db';
import {
  AIProviderError,
  analyzeTranscriptWithGemini,
  autocompleteTitleWithGemini,
  extractScheduleSpecWithGemini,
  interpretTaskWithGemini,
  polishProjectScopeWithGemini,
  proposeSkillRevisionWithGemini,
  suggestPhaseTasksWithRag,
  summarizeDelayEvidenceWithGemini,
  transcribeAudioWithGemini,
} from '@/lib/ai';
import { getDeterministicRagBlueprints, retrieveConstructionRagContext } from '@/lib/constructionRag';
import type { PhaseStageKey } from '@/lib/types';

const aiActionRateBuckets = new Map<string, number[]>();

function checkAiRateLimit(
  userId: string,
  action: 'autocomplete' | 'polish_project_scope',
  maxPerMinute: number,
  minCooldownMs = 1000
): string | null {
  const now = Date.now();
  const key = `${userId}:${action}`;
  const recent = (aiActionRateBuckets.get(key) || []).filter((ts) => now - ts < 60_000);
  const lastTs = recent[recent.length - 1];
  if (lastTs && now - lastTs < minCooldownMs) {
    return 'لطفاً یک لحظه صبر کنید و سپس دوباره درخواست دهید.';
  }
  if (recent.length >= maxPerMinute) {
    return 'تعداد درخواست‌های شما به سرویس هوش مصنوعی در این دقیقه به سقف مجاز رسیده است؛ کمی بعد دوباره تلاش کنید.';
  }
  recent.push(now);
  aiActionRateBuckets.set(key, recent);
  return null;
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    action?:
      | 'interpret_task'
      | 'clarify_task'
      | 'autocomplete'
      | 'extract_schedule_spec'
      | 'transcribe_meeting'
      | 'analyze_meeting'
      | 'transcribe_chat_voice'
      | 'summarize_delay'
      | 'propose_skill_revision'
      | 'polish_project_scope'
      | 'suggest_phase_tasks'
      | 'load_rag_templates';
    projectId?: string;
    projectType?: string;
    phaseId?: string;
    stageKey?: PhaseStageKey;
    selectedWorkPackageIds?: string[];
    title?: string;
    description?: string;
    phaseTitle?: string;
    kind?: 'task' | 'project';
    query?: string;
    namingHint?: string;
    exclude?: string[];
    changeText?: string;
    meetingId?: string;
    messageId?: string;
    taskId?: string;
    userId?: string;
    discipline?: string;
    criterionId?: string;
  };

  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  try {
    if (body.action === 'interpret_task' || body.action === 'clarify_task') {
      if (!body.projectId || !body.title?.trim()) {
        return NextResponse.json({ error: 'پروژه و عنوان کار الزامی است.' }, { status: 400 });
      }
      const access = requireProjectAccess(req, body.projectId, 'view_project', auth.db);
      if ('errorStatus' in access) {
        return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
      }
      const proj = auth.db.projects.find((p) => p.id === body.projectId);
      const result = await interpretTaskWithGemini({
        projectTitle: proj?.title || 'پروژه ساختمانی',
        projectType: proj?.projectType || 'ساختمانی',
        phaseTitle: body.phaseTitle || 'اجرا',
        title: body.title.trim(),
        description: body.description?.trim() || '',
        aiSettings: auth.db.aiSettings,
      });
      return NextResponse.json({ suggestion: result });
    }

    if (body.action === 'autocomplete') {
      const rateLimitErr = checkAiRateLimit(auth.user.id, 'autocomplete', 12, 1000);
      if (rateLimitErr) {
        return NextResponse.json({ error: rateLimitErr }, { status: 429 });
      }
      const suggestions = await autocompleteTitleWithGemini({
        kind: body.kind === 'project' ? 'project' : 'task',
        projectTitle: auth.db.projects.find((p) => p.id === body.projectId)?.title,
        projectType: body.projectType,
        query: typeof body.query === 'string' ? body.query : '',
        namingHint: typeof body.namingHint === 'string' ? body.namingHint : undefined,
        exclude: Array.isArray(body.exclude) ? body.exclude : [],
        aiSettings: auth.db.aiSettings,
      });
      return NextResponse.json({
        suggestions,
        ...(suggestions.length === 0
          ? {
              message:
                'این بخش فقط برای پیشنهاد عنوان‌های مرتبط با پروژه است؛ عبارت یا ایدهٔ مرتبط‌تری وارد کنید.',
            }
          : {}),
      });
    }

    if (body.action === 'polish_project_scope') {
      const rateLimitErr = checkAiRateLimit(auth.user.id, 'polish_project_scope', 8, 1500);
      if (rateLimitErr) {
        return NextResponse.json({ error: rateLimitErr }, { status: 429 });
      }
      if (typeof body.description !== 'string' || !body.description.trim()) {
        return NextResponse.json(
          { error: 'برای ویرایش هوشمند، ابتدا متن توضیحات و محدوده پروژه را بنویسید.' },
          { status: 400 }
        );
      }
      const polished = await polishProjectScopeWithGemini({
        title: typeof body.title === 'string' ? body.title : undefined,
        projectType: typeof body.projectType === 'string' ? body.projectType : undefined,
        text: body.description,
        aiSettings: auth.db.aiSettings,
      });
      return NextResponse.json(polished);
    }

    if (body.action === 'suggest_phase_tasks' || body.action === 'load_rag_templates') {
      if (!body.projectId) {
        return NextResponse.json({ error: 'شناسه پروژه الزامی است.' }, { status: 400 });
      }
      const access = requireProjectAccess(req, body.projectId, 'view_project', auth.db);
      if ('errorStatus' in access) {
        return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
      }
      const proj = auth.db.projects.find((p) => p.id === body.projectId);
      if (!proj) {
        return NextResponse.json({ error: 'پروژه یافت نشد.' }, { status: 404 });
      }
      const phase = body.phaseId
        ? auth.db.phases.find((ph) => ph.id === body.phaseId && ph.projectId === body.projectId)
        : undefined;
      const phaseTitle = body.phaseTitle?.trim() || phase?.title || 'اجرا و کارگاه';
      const stageKey = body.stageKey || phase?.stageKey;
      const existingTaskTitles = auth.db.tasks
        .filter((t) => t.projectId === body.projectId && (!phase || t.phaseId === phase.id))
        .map((t) => t.title);

      if (body.action === 'load_rag_templates') {
        const rag = retrieveConstructionRagContext({
          projectTitle: proj.title,
          projectType: proj.projectType,
          projectDescription: proj.description,
          phaseTitle,
          stageKey,
          selectedWorkPackageIds: body.selectedWorkPackageIds,
        });
        const deterministic = getDeterministicRagBlueprints({
          projectTitle: proj.title,
          projectType: proj.projectType,
          projectDescription: proj.description,
          phaseTitle,
          stageKey,
          selectedWorkPackageIds: body.selectedWorkPackageIds,
          existingTaskTitles,
        });
        return NextResponse.json({
          mode: 'rag_standard_library',
          engineUsed: 'rag_standard_library',
          modelName: 'پایگاه دانش ساخت‌وساز (RAG)',
          detectedStage: deterministic.detectedStage,
          phaseSummary: `الگوهای استاندارد استخراج‌شده از پایگاه دانش فنی ساخت‌وساز (RAG) برای «${phaseTitle}» در پروژه «${proj.title}».`,
          ragSources: rag.chunks.map((c) => ({
            id: c.chunk.id,
            workPackageLabel: c.chunk.workPackageLabel,
            standardRef: c.chunk.standardRef,
            matchedTerms: c.matchedTerms,
          })),
          tasks: deterministic.tasks.map((bp, idx) => ({
            title: bp.title,
            description: bp.description,
            discipline: bp.discipline,
            priority: bp.priority,
            durationDays: bp.durationDays,
            estimatedHours: bp.estimatedHours,
            workPackage: bp.workPackage,
            standardRef: bp.standardRef,
            subtasks: bp.subtasks,
            predecessorIndex: idx > 0 ? idx - 1 : null,
          })),
        });
      }

      const suggested = await suggestPhaseTasksWithRag({
        projectTitle: proj.title,
        projectType: proj.projectType,
        projectDescription: proj.description,
        targetDurationDays: proj.targetDurationDays,
        phaseTitle,
        stageKey,
        existingTaskTitles,
        selectedWorkPackageIds: body.selectedWorkPackageIds,
        aiSettings: auth.db.aiSettings,
      });

      return NextResponse.json({
        mode: 'ai_rag',
        ...suggested,
      });
    }

    if (body.action === 'extract_schedule_spec') {
      if (!body.projectId || !body.changeText?.trim()) {
        return NextResponse.json({ error: 'متن درخواست تغییر الزامی است.' }, { status: 400 });
      }
      const access = requireProjectAccess(req, body.projectId, 'view_project', auth.db);
      if ('errorStatus' in access) {
        return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
      }
      const proj = auth.db.projects.find((p) => p.id === body.projectId);
      const tasks = auth.db.tasks.filter((t) => t.projectId === body.projectId);
      const spec = await extractScheduleSpecWithGemini({
        projectTitle: proj?.title || 'پروژه',
        changeText: body.changeText.trim(),
        tasks,
        aiSettings: auth.db.aiSettings,
      });
      return NextResponse.json({ spec });
    }

    if (body.action === 'transcribe_meeting') {
      if (!body.projectId || !body.meetingId) {
        return NextResponse.json({ error: 'شناسه جلسه الزامی است.' }, { status: 400 });
      }
      const access = requireProjectAccess(req, body.projectId, 'access_meetings', auth.db);
      if ('errorStatus' in access) {
        return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
      }
      const meeting = auth.db.meetings.find(
        (m) => m.id === body.meetingId && m.projectId === body.projectId
      );
      if (!meeting || !meeting.audioFileId) {
        return NextResponse.json({ error: 'فایل صوتی جلسه یافت نشد.' }, { status: 404 });
      }
      const buf = readUploadedBuffer(meeting.audioFileId);
      if (!buf) {
        return NextResponse.json({ error: 'فایل صوتی در مخزن یافت نشد.' }, { status: 404 });
      }
      const segments = await transcribeAudioWithGemini({
        audioBase64: buf.toString('base64'),
        mimeType: meeting.audioMimeType || 'audio/wav',
        title: meeting.title,
        aiSettings: auth.db.aiSettings,
      });
      const updated = await mutateDatabase((db) => {
        const m = db.meetings.find((item) => item.id === body.meetingId);
        if (!m) return null;
        m.transcriptSegments = segments;
        m.status = 'transcribed';
        m.errorMessage = undefined;
        return m;
      });
      return NextResponse.json({ meeting: updated });
    }

    if (body.action === 'analyze_meeting') {
      if (!body.projectId || !body.meetingId) {
        return NextResponse.json({ error: 'شناسه جلسه الزامی است.' }, { status: 400 });
      }
      const access = requireProjectAccess(req, body.projectId, 'access_meetings', auth.db);
      if ('errorStatus' in access) {
        return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
      }
      const meeting = auth.db.meetings.find(
        (m) => m.id === body.meetingId && m.projectId === body.projectId
      );
      if (!meeting || meeting.transcriptSegments.length === 0) {
        return NextResponse.json({ error: 'ابتدا باید متن صورت‌جلسه پیاده‌سازی شود.' }, { status: 400 });
      }
      const analysis = await analyzeTranscriptWithGemini({
        title: meeting.title,
        segments: meeting.transcriptSegments,
        aiSettings: auth.db.aiSettings,
      });
      const updated = await mutateDatabase((db) => {
        const m = db.meetings.find((item) => item.id === body.meetingId);
        if (!m) return null;
        m.analysis = analysis;
        m.status = 'ready';
        m.errorMessage = undefined;
        return m;
      });
      return NextResponse.json({ meeting: updated });
    }

    if (
      body.action === 'transcribe_chat_voice' ||
      (body.action as string) === 'transcribe_voice_message'
    ) {
      if (!body.projectId || !body.messageId) {
        return NextResponse.json({ error: 'شناسه پیام صوتی الزامی است.' }, { status: 400 });
      }
      const access = requireProjectAccess(req, body.projectId, 'view_project', auth.db);
      if ('errorStatus' in access) {
        return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
      }
      const msg = auth.db.chatMessages.find(
        (m) => m.id === body.messageId && m.projectId === body.projectId
      );
      if (!msg || !msg.audioFileId) {
        return NextResponse.json({ error: 'پیام صوتی یافت نشد.' }, { status: 404 });
      }
      const ch = auth.db.chatChannels.find(
        (c) => c.id === msg.channelId && c.projectId === body.projectId
      );
      if (!ch || !ch.participantIds.includes(access.user.id)) {
        return NextResponse.json(
          { error: 'شما عضو این کانال چت نیستید و مجوز پیاده‌سازی این پیام را ندارید.' },
          { status: 403 }
        );
      }
      const buf = readUploadedBuffer(msg.audioFileId);
      if (!buf) {
        return NextResponse.json({ error: 'فایل صوتی یافت نشد.' }, { status: 404 });
      }
      const segs = await transcribeAudioWithGemini({
        audioBase64: buf.toString('base64'),
        mimeType: msg.audioMimeType || 'audio/webm',
        title: 'پیام صوتی چت داخلی',
        aiSettings: auth.db.aiSettings,
      });
      const text = segs.map((s) => s.text).join(' ');
      const updated = await mutateDatabase((db) => {
        const target = db.chatMessages.find((m) => m.id === body.messageId);
        if (!target) return null;
        target.transcriptText = text;
        target.analysisStatus = 'ready';
        target.analysisError = undefined;
        return target;
      });
      return NextResponse.json({ message: updated });
    }

    if (body.action === 'summarize_delay') {
      if (!body.projectId || !body.taskId) {
        return NextResponse.json({ error: 'شناسه فعالیت الزامی است.' }, { status: 400 });
      }
      const access = requireProjectAccess(req, body.projectId, 'view_activity_logs', auth.db);
      if ('errorStatus' in access) {
        return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
      }
      const task = auth.db.tasks.find(
        (t) => t.id === body.taskId && t.projectId === body.projectId
      );
      if (!task) return NextResponse.json({ error: 'فعالیت یافت نشد.' }, { status: 404 });

      const evidenceItems: Array<{ sourceType: string; sourceId: string; label: string; detail: string }> = [];
      if (task.blockerNote) {
        evidenceItems.push({
          sourceType: 'blocker',
          sourceId: task.id,
          label: 'یادداشت مانع اجرایی',
          detail: task.blockerNote,
        });
      }
      for (const depId of task.dependencyIds) {
        const pred = auth.db.tasks.find((t) => t.id === depId);
        if (pred) {
          evidenceItems.push({
            sourceType: 'dependency',
            sourceId: pred.id,
            label: `پیش‌نیاز: ${pred.title}`,
            detail: `پایان برنامه‌ای ${pred.baselineEndDate}، پیش‌بینی/پایان فعلی ${pred.endDate} ساعت ${pred.scheduledEndTime || '16:00'}`,
          });
        }
      }
      const confirmed = auth.db.delayInvestigations.find(d => d.taskId === task.id && d.projectId === task.projectId)?.linkedReportIds ?? [];
      const relatedReports = auth.db.reports.filter(r => r.projectId === task.projectId &&
        (task.sourceReportId === r.id || confirmed.includes(r.id) || auth.db.decisions.some(d =>
          d.projectId === task.projectId && d.reportId === r.id && d.appliedTaskId === task.id)));
      for (const rep of relatedReports) {
        evidenceItems.push({
          sourceType: 'report',
          sourceId: rep.id,
          label: rep.title,
          detail: rep.summary.slice(0, 180),
        });
      }
      const relatedActs = auth.db.activityEvents
        .filter((a) => a.projectId === body.projectId && (a.referenceId === task.id || a.userId === task.assigneeId))
        .slice(0, 5);
      for (const act of relatedActs) {
        evidenceItems.push({
          sourceType: act.source,
          sourceId: act.id,
          label: act.actionLabel,
          detail: `${act.detail} (${act.outcome})`,
        });
      }

      const aiResult = await summarizeDelayEvidenceWithGemini({
        taskTitle: task.title,
        plannedEnd: task.baselineEndDate,
        actualOrForecastEnd: task.actualEndDate || task.endDate,
        evidenceItems,
        aiSettings: auth.db.aiSettings,
      });

      const saved = await mutateDatabase((db) => {
        const now = new Date().toISOString();
        let inv = db.delayInvestigations.find(
          (d) => d.taskId === task.id && d.projectId === task.projectId
        );
        if (!inv) {
          inv = {
            id: `dly_${Date.now()}`,
            projectId: task.projectId,
            taskId: task.id,
            status: 'open',
            causeSummary: aiResult.summary,
            isUnknownCause: aiResult.isUnknownCause,
            linkedActivityIds: relatedActs.map((a) => a.id),
            updatedAt: now,
          };
          db.delayInvestigations.unshift(inv);
        }
        inv.aiSummary = {
          ...aiResult,
          generatedAt: now,
        };
        inv.updatedAt = now;
        return inv;
      });

      return NextResponse.json({ investigation: saved });
    }

    if (body.action === 'propose_skill_revision') {
      if (!body.projectId || !body.userId || !body.discipline || !body.criterionId) {
        return NextResponse.json({ error: 'اطلاعات پیشنهاد اصلاح امتیاز ناقص است.' }, { status: 400 });
      }
      const access = requireProjectAccess(req, body.projectId, 'manage_members', auth.db);
      if ('errorStatus' in access) {
        return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
      }
      const isProjectMember = auth.db.memberships.some(
        (m) => m.projectId === body.projectId && m.userId === body.userId
      );
      if (!isProjectMember) {
        return NextResponse.json(
          { error: 'کاربر انتخاب‌شده عضو این پروژه نیست.' },
          { status: 403 }
        );
      }
      const targetUser = auth.db.users.find((u) => u.id === body.userId);
      const rubric = auth.db.rubrics.find((r) => r.discipline === body.discipline);
      const crit = rubric?.criteria.find((c) => c.id === body.criterionId);
      const assessment = auth.db.skillAssessments.find(
        (a) => a.userId === body.userId && a.discipline === body.discipline
      );
      if (!targetUser || !crit) {
        return NextResponse.json({ error: 'کاربر یا معیار ارزیابی یافت نشد.' }, { status: 404 });
      }
      const currentScore = assessment?.scores[crit.id] ?? 75;
      const userTasks = auth.db.tasks.filter((t) => t.assigneeId === targetUser.id);
      const perfText = userTasks
        .map((t) => `- ${t.title}: وضعیت ${t.status}، پیشرفت ${t.progress}٪`)
        .join('\n');

      const proposal = await proposeSkillRevisionWithGemini({
        employeeName: targetUser.fullName,
        criterionLabel: crit.label,
        currentScore,
        performanceSummary: perfText || 'بدون کار ثبت‌شده در این بازه',
        aiSettings: auth.db.aiSettings,
      });

      const created = await mutateDatabase((db) => {
        const rec = {
          id: `srev_${Date.now()}`,
          userId: targetUser.id,
          projectId: body.projectId || '',
          discipline: body.discipline as 'architecture' | 'civil' | 'electrical' | 'mep',
          criterionId: crit.id,
          criterionLabel: crit.label,
          originalScore: currentScore,
          proposedScore: proposal.proposedScore,
          finalScore: null,
          status: 'pending_review' as const,
          reason: proposal.reason,
          proposedBy: 'ai' as const,
          supportingRecordIds: userTasks.slice(0, 3).map((t) => t.id),
          supportingSummary: proposal.reason,
          createdAt: new Date().toISOString(),
        };
        db.scoreRevisions.unshift(rec);
        return rec;
      });
      return NextResponse.json({ revision: created });
    }

    return NextResponse.json({ error: 'عملیات هوش مصنوعی پشتیبانی نمی‌شود.' }, { status: 400 });
  } catch (err) {
    if (err instanceof AIProviderError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json(
      { error: 'خطای غیرمنتظره در ارتباط با سرویس هوش مصنوعی.' },
      { status: 500 }
    );
  }
}
