import { canExecuteTask } from './rbac';
import type {
  DatabaseState,
  DecisionItem,
  Report,
  ScheduleImpactPreview,
  Task,
} from './types';
import { addWorkdays, formatJalaliShort } from './jalali';
import { getProjectScheduleEnd, previewScheduleChange, recalculateProjectSchedule } from './scheduler';
import { getEligibleReportRecipients, hasProjectPermission } from './rbac';

export function submitReportForReview(
  db: DatabaseState,
  params: { reportId: string; actorId: string; recipientId: string; projectId?: string }
): { ok: true; report: Report } | { ok: false; error: string; status: number } {
  const report = db.reports.find(
    (r) => r.id === params.reportId && (!params.projectId || r.projectId === params.projectId)
  );
  if (!report) return { ok: false, error: 'گزارش یافت نشد.', status: 404 };

  const canManageApproval = hasProjectPermission(db, params.actorId, report.projectId, 'approve_changes');
  if (report.authorId !== params.actorId && !canManageApproval) {
    return {
      ok: false,
      error: 'فقط نویسنده گزارش یا مدیر دارای مجوز تأیید می‌تواند این گزارش را برای بررسی ارسال کند.',
      status: 403,
    };
  }

  if (report.status === 'approved' || report.status === 'pending_review') {
    return {
      ok: false,
      error:
        report.status === 'approved'
          ? 'گزارش تأییدشده قابل ارسال مجدد نیست؛ لطفاً گزارش جدید ثبت کنید.'
          : 'این گزارش هم‌اکنون در انتظار بررسی است.',
      status: 409,
    };
  }

  const eligible = getEligibleReportRecipients(db, report.projectId);
  if (!eligible.some((e) => e.userId === params.recipientId)) {
    return {
      ok: false,
      error: 'گیرنده انتخاب‌شده مجوز بررسی گزارش در این پروژه را ندارد.',
      status: 403,
    };
  }

  const now = new Date().toISOString();
  const isResubmission = report.status === 'needs_revision' || report.status === 'rejected';
  if (isResubmission) {
    report.version += 1;
  }
  report.versions.push({
    version: report.version,
    title: report.title,
    summary: report.summary,
    savedAt: now,
  });
  const prevStatus = report.status;
  report.status = 'pending_review';
  report.recipientId = params.recipientId;
  report.updatedAt = now;
  report.reviewHistory.unshift({
    id: `rh_${Date.now()}`,
    version: report.version,
    reviewerId: params.actorId,
    action: isResubmission ? 'resubmitted' : 'submitted',
    createdAt: now,
  });

  const actor = db.users.find((u) => u.id === params.actorId);
  db.notifications.unshift({
    id: `ntf_${Date.now()}_rep`,
    projectId: report.projectId,
    userId: params.recipientId,
    title: isResubmission ? 'ارسال مجدد گزارش اصلاح‌شده' : 'گزارش جدید در انتظار بررسی',
    body: `${actor?.fullName || 'عضو تیم'} گزارش «${report.title}» (نسخه ${report.version}) را برای بررسی ارسال کرد.`,
    linkHref: `/approvals?reportId=${report.id}`,
    category: 'report',
    read: false,
    createdAt: now,
  });

  db.auditEvents.unshift({
    id: `aud_${Date.now()}_rep`,
    projectId: report.projectId,
    actorId: params.actorId,
    actorLabel: actor?.fullName || 'کاربر',
    eventType: 'report_submitted',
    title: isResubmission ? 'ارسال مجدد گزارش برای بررسی' : 'ارسال گزارش برای بررسی',
    referenceLabel: `${report.title} (نسخه ${report.version})`,
    beforeValue: prevStatus === 'draft' ? 'پیش‌نویس' : 'نیاز به اصلاح',
    afterValue: 'در انتظار بررسی',
    sourceReportId: report.id,
    sourceMeetingId: report.sourceMeetingId,
    createdAt: now,
  });

  return { ok: true, report };
}

export function reviewReportAction(
  db: DatabaseState,
  params: {
    reportId: string;
    reviewerId: string;
    action: 'approved' | 'rejected' | 'needs_revision';
    reason?: string;
    projectId?: string;
  }
): { ok: true; report: Report } | { ok: false; error: string; status: number } {
  const report = db.reports.find(
    (r) => r.id === params.reportId && (!params.projectId || r.projectId === params.projectId)
  );
  if (!report) return { ok: false, error: 'گزارش یافت نشد.', status: 404 };

  if (!hasProjectPermission(db, params.reviewerId, report.projectId, 'approve_changes')) {
    return { ok: false, error: 'مجوز بررسی و تأیید گزارش در این پروژه را ندارید.', status: 403 };
  }

  if (report.status !== 'pending_review') {
    return {
      ok: false,
      error: 'فقط گزارش‌های در وضعیت «در انتظار بررسی» قابل تأیید یا رد هستند.',
      status: 409,
    };
  }

  if (
    (params.action === 'rejected' || params.action === 'needs_revision') &&
    (!params.reason || params.reason.trim().length < 3)
  ) {
    return {
      ok: false,
      error: 'ثبت دلیل مشخص برای رد یا درخواست اصلاح گزارش الزامی است.',
      status: 400,
    };
  }

  const now = new Date().toISOString();
  const prevStatus = report.status;
  report.status = params.action;
  report.updatedAt = now;
  report.reviewHistory.unshift({
    id: `rh_${Date.now()}`,
    version: report.version,
    reviewerId: params.reviewerId,
    action: params.action,
    reason: params.reason?.trim(),
    createdAt: now,
  });

  const reviewer = db.users.find((u) => u.id === params.reviewerId);
  const label =
    params.action === 'approved'
      ? 'تأییدشده'
      : params.action === 'rejected'
        ? 'ردشده'
        : 'نیاز به اصلاح';

  db.notifications.unshift({
    id: `ntf_${Date.now()}_rrev`,
    projectId: report.projectId,
    userId: report.authorId,
    title: `نتیجه بررسی گزارش: ${label}`,
    body: params.reason
      ? `${reviewer?.fullName || 'مدیر پروژه'} گزارش «${report.title}» را با وضعیت «${label}» ثبت کرد. دلیل: ${params.reason}`
      : `${reviewer?.fullName || 'مدیر پروژه'} گزارش «${report.title}» را تأیید کرد.`,
    linkHref: `/reports/${report.id}`,
    category: 'report',
    read: false,
    createdAt: now,
  });

  db.auditEvents.unshift({
    id: `aud_${Date.now()}_rrev`,
    projectId: report.projectId,
    actorId: params.reviewerId,
    actorLabel: reviewer?.fullName || 'مدیر پروژه',
    eventType: 'report_reviewed',
    title: `بررسی گزارش (${label})`,
    referenceLabel: `${report.title} (نسخه ${report.version})`,
    beforeValue: prevStatus === 'pending_review' ? 'در انتظار بررسی' : prevStatus,
    afterValue: label,
    sourceReportId: report.id,
    sourceMeetingId: report.sourceMeetingId,
    createdAt: now,
  });

  return { ok: true, report };
}

export function buildDecisionSchedulePreview(
  db: DatabaseState,
  decision: DecisionItem
): ScheduleImpactPreview | null {
  if (!decision.scheduleSpec) return null;
  const project = db.projects.find((p) => p.id === decision.projectId);
  if (!project) return null;
  const projectTasks = db.tasks.filter((t) => t.projectId === project.id);
  const firstPhase = db.phases.find((ph) => ph.projectId === project.id);

  const { preview } = previewScheduleChange({
    tasks: projectTasks,
    scheduleVersion: project.scheduleVersion,
    projectId: project.id,
    spec: decision.scheduleSpec,
    defaultPhaseId: firstPhase?.id,
  });
  decision.lastPreview = preview;
  return preview;
}

export function reviewDecisionAction(
  db: DatabaseState,
  params: {
    decisionId: string;
    reviewerId: string;
    action: 'approved' | 'rejected' | 'needs_revision';
    reason?: string;
    assigneeId?: string | null;
    expectedScheduleVersion?: number;
    idempotencyKey?: string;
  }
):
  | { ok: true; decision: DecisionItem; idempotentReplay?: boolean }
  | { ok: false; error: string; status: number; code?: string } {
  const decision = db.decisions.find((d) => d.id === params.decisionId);
  if (!decision) return { ok: false, error: 'تصمیم یا درخواست تغییر یافت نشد.', status: 404 };

  if (!hasProjectPermission(db, params.reviewerId, decision.projectId, 'approve_changes')) {
    return {
      ok: false,
      error: 'نقش شما در این پروژه مجوز تأیید یا رد درخواست تغییر را ندارد.',
      status: 403,
    };
  }

  // Idempotency check: prevent duplicate task creation, duplicate schedule shifts, and duplicate notifications
  if (
    params.action === 'approved' &&
    decision.status === 'approved' &&
    (!params.idempotencyKey ||
      !decision.appliedIdempotencyKey ||
      decision.appliedIdempotencyKey === params.idempotencyKey)
  ) {
    return { ok: true, decision, idempotentReplay: true };
  }

  if (decision.status === 'approved') {
    return {ok:false,status:409,error:'تصمیم تأیید شده است. برای اصلاح، پروندهٔ تازه ثبت کنید.'};
  }

  if (
    (params.action === 'rejected' || params.action === 'needs_revision') &&
    (!params.reason || params.reason.trim().length < 3)
  ) {
    return {
      ok: false,
      error: 'ثبت دلیل برای رد کردن یا درخواست اصلاح الزامی است.',
      status: 400,
    };
  }

  const project = db.projects.find((p) => p.id === decision.projectId);
  if (!project) return { ok: false, error: 'پروژه مرتبط یافت نشد.', status: 404 };

  const now = new Date().toISOString();
  const reviewer = db.users.find((u) => u.id === params.reviewerId);

  if (params.action === 'approved') {
    const executor = params.assigneeId ?? decision.proposedAssigneeId ??
      db.tasks.find(t => t.projectId === project.id && t.id === decision.scheduleSpec?.targetTaskId)?.assigneeId;
    if ((executor && !canExecuteTask(db, executor, project.id)) ||
        (decision.scheduleSpec?.kind === 'add_task' && !executor)) {
      return {ok: false, status: 400, error: 'مسئول مجاز اجرای فعالیت را مشخص کنید.'};
    }
    if (
      params.expectedScheduleVersion !== undefined &&
      params.expectedScheduleVersion !== project.scheduleVersion
    ) {
      buildDecisionSchedulePreview(db, decision);
      return {
        ok: false,
        status: 409,
        code: 'STALE_PREVIEW',
        error:
          'برنامه زمان‌بندی پروژه پس از مشاهده پیش‌نمایش تغییر کرده است. لطفاً پیش‌نمایش به‌روزشده را مجدداً بررسی و سپس تأیید کنید.',
      };
    }

    const prevTasks = db.tasks.filter((t) => t.projectId === project.id);
    const firstPhase = db.phases.find((ph) => ph.projectId === project.id);
    let beforeSummary = 'در انتظار بررسی';
    let afterSummary = 'تأییدشده';
    let appliedTaskId: string | undefined = decision.affectedTaskId;

    if (decision.scheduleSpec) {
      const targetBefore = decision.scheduleSpec.targetTaskId
        ? prevTasks.find((t) => t.id === decision.scheduleSpec?.targetTaskId)
        : undefined;

      const { preview, updatedTasks } = previewScheduleChange({
        tasks: prevTasks,
        scheduleVersion: project.scheduleVersion,
        projectId: project.id,
        spec: {
          ...decision.scheduleSpec,
          newTaskAssigneeId: params.assigneeId ?? decision.proposedAssigneeId ?? null,
        },
        defaultPhaseId: firstPhase?.id,
      });

      const finalTasks: Task[] = updatedTasks.map((t) => {
        if (t.id === 'tsk_preview_new') {
          const realId = `tsk_${Date.now()}`;
          appliedTaskId = realId;
          return {
            ...t,
            id: realId,
            assigneeId: params.assigneeId ?? decision.proposedAssigneeId ?? null,
            sourceDecisionId: decision.id,
            sourceReportId: decision.reportId,
            sourceMeetingId: decision.sourceMeetingId,
            updatedAt: now,
          };
        }
        if (t.id === decision.scheduleSpec?.targetTaskId) {
          return {
            ...t,
            assigneeId: params.assigneeId ?? t.assigneeId,
            sourceDecisionId: decision.id,
            sourceReportId: decision.reportId,
            sourceMeetingId: decision.sourceMeetingId,
            updatedAt: now,
          };
        }
        return { ...t, updatedAt: now };
      });

      const recalc = recalculateProjectSchedule(finalTasks);
      db.tasks = db.tasks.filter((t) => t.projectId !== project.id).concat(recalc.tasks);
      project.scheduleVersion += 1;
      project.endDate =
        getProjectScheduleEnd(recalc.tasks) > project.endDate
          ? getProjectScheduleEnd(recalc.tasks)
          : project.endDate;
      project.updatedAt = now;
      decision.lastPreview = preview;

      const targetAfter = appliedTaskId
        ? recalc.tasks.find((t) => t.id === appliedTaskId)
        : undefined;
      if (targetBefore && targetAfter) {
        beforeSummary = `${formatJalaliShort(targetBefore.startDate)} تا ${formatJalaliShort(targetBefore.endDate)}`;
        afterSummary = `${formatJalaliShort(targetAfter.startDate)} تا ${formatJalaliShort(targetAfter.endDate)}`;
      } else if (targetAfter) {
        beforeSummary = 'بدون فعالیت در گانت';
        afterSummary = `${targetAfter.title} (${formatJalaliShort(targetAfter.startDate)} تا ${formatJalaliShort(targetAfter.endDate)})`;
      }
    }

    // If linked cost estimate exists, approve and preserve its version atomically
    if (decision.linkedEstimateId) {
      const est = db.costEstimates.find(
        (e) => e.id === decision.linkedEstimateId && e.projectId === decision.projectId
      );
      if (est && est.status !== 'approved') {
        est.status = 'approved';
        est.versions.push({
          version: est.version,
          stage: est.constructionStage,
          netCostRial: est.netCostRial,
          lines: est.lines,
          savedAt: now,
          status: 'approved',
        });
      }
    }

    decision.status = 'approved';
    decision.reviewedBy = params.reviewerId;
    decision.reviewedAt = now;
    decision.appliedIdempotencyKey = params.idempotencyKey || `approved:${decision.id}`;
    decision.appliedTaskId = appliedTaskId;
    if (params.assigneeId !== undefined) {
      decision.proposedAssigneeId = params.assigneeId;
    }

    const notifyTargets = new Set<string>([decision.createdBy]);
    if (executor) notifyTargets.add(executor);
    for (const uid of notifyTargets) {
      if (!hasProjectPermission(db, uid, project.id, 'view_project')) continue;
      db.notifications.unshift({
        id: `ntf_${Date.now()}_${uid}`,
        projectId: project.id,
        userId: uid,
        title: !decision.scheduleSpec ? `تأیید ${decision.code}` : `تأیید و اعمال ${decision.code} در برنامه زمان‌بندی`,
        body: !decision.scheduleSpec ? `«${decision.title}» بدون تغییر در برنامه تأیید شد.` : `${reviewer?.fullName || 'مدیر پروژه'} «${decision.title}» را تأیید کرد و برنامه گانت پروژه ${project.title} به‌روزرسانی شد.`,
        linkHref: !decision.scheduleSpec ? `/approvals?projectId=${project.id}&decisionId=${decision.id}` : appliedTaskId
          ? `/projects/${project.id}/tasks/${appliedTaskId}`
          : `/projects/${project.id}/gantt`,
        category: 'approval',
        read: false,
        createdAt: now,
      });
    }

    db.auditEvents.unshift({
      id: `aud_${Date.now()}_dec`,
      projectId: project.id,
      actorId: params.reviewerId,
      actorLabel: reviewer?.fullName || 'مدیر پروژه',
      eventType: 'schedule_change',
      title: decision.scheduleSpec ? 'تأیید درخواست تغییر و اعمال در گانت' : 'تصویب بدون تغییر گانت',
      referenceLabel: `${decision.code} — ${decision.title}`,
      beforeValue: beforeSummary,
      afterValue: afterSummary,
      sourceDecisionId: decision.id,
      sourceReportId: decision.reportId,
      sourceMeetingId: decision.sourceMeetingId,
      sourceTaskId: appliedTaskId,
      createdAt: now,
    });

    return { ok: true, decision };
  }

  // Rejected or needs_revision
  decision.status = params.action;
  decision.reviewedBy = params.reviewerId;
  decision.reviewedAt = now;
  decision.reviewReason = params.reason?.trim();

  const label = params.action === 'rejected' ? 'ردشده' : 'نیاز به اصلاح';
  db.notifications.unshift({
    id: `ntf_${Date.now()}_drej`,
    projectId: project.id,
    userId: decision.createdBy,
    title: `${decision.code}: ${label}`,
    body: `${reviewer?.fullName || 'مدیر پروژه'} «${decision.title}» را با دلیل «${decision.reviewReason}» بررسی کرد.`,
    linkHref: `/approvals?decisionId=${decision.id}`,
    category: 'decision',
    read: false,
    createdAt: now,
  });

  db.auditEvents.unshift({
    id: `aud_${Date.now()}_drej`,
    projectId: project.id,
    actorId: params.reviewerId,
    actorLabel: reviewer?.fullName || 'مدیر پروژه',
    eventType: 'decision_reviewed',
    title: `ثبت نتیجه بررسی (${label})`,
    referenceLabel: `${decision.code} — ${decision.title}`,
    beforeValue: 'در انتظار بررسی',
    afterValue: `${label} · ${decision.reviewReason}`,
    sourceDecisionId: decision.id,
    sourceReportId: decision.reportId,
    sourceMeetingId: decision.sourceMeetingId,
    createdAt: now,
  });

  // Unused import guard for addWorkdays
  void addWorkdays;
  return { ok: true, decision };
}
