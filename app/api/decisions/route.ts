import { readDatabaseAsync } from '@/lib/db';
import { canExecuteTask } from '@/lib/rbac';
import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { buildDecisionSchedulePreview, reviewDecisionAction } from '@/lib/approvals';
import type {
  DecisionImpactType,
  DecisionItem,
  DecisionKind,
  ScheduleChangeSpec,
} from '@/lib/types';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    projectId?: string;
    reportId?: string;
    sourceMeetingId?: string;
    title?: string;
    reason?: string;
    kind?: DecisionKind;
    impactType?: DecisionImpactType;
    affectedTaskId?: string;
    proposedAssigneeId?: string | null;
    proposedEffectLabel?: string;
    scheduleSpec?: ScheduleChangeSpec;
    linkedEstimateId?: string;
  };

  if (!body.projectId || !body.title?.trim() || !body.reason?.trim()) {
    return NextResponse.json({ error: 'پروژه، عنوان و دلیل تصمیم/تغییر الزامی است.' }, { status: 400 });
  }

  const access = requireProjectAccess(req, body.projectId, 'view_project', await readDatabaseAsync());
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  if ((body.proposedAssigneeId && !canExecuteTask(access.db, body.proposedAssigneeId, body.projectId)) ||
      (body.reportId && !access.db.reports.some(r => r.id === body.reportId && r.projectId === body.projectId)) ||
      (body.reportId && body.scheduleSpec && body.impactType !== 'schedule')) {
    return NextResponse.json({error: 'مسئول، گزارش یا نوع اثر معتبر نیست.'}, {status: 400});
  }
  const created = await mutateDatabase((db) => {
    const now = new Date().toISOString();
    const num = db.decisions.length + 11;
    const item: DecisionItem = {
      id: `dec_${Date.now()}`,
      code: `${body.kind === 'decision' ? 'تصمیم' : 'تغییر'} ۰${num}`,
      projectId: body.projectId!,
      reportId: body.reportId,
      sourceMeetingId: body.sourceMeetingId,
      title: body.title!.trim(),
      reason: body.reason!.trim(),
      kind: body.kind || 'change_request',
      impactType: body.impactType || 'schedule',
      affectedTaskId: body.affectedTaskId || body.scheduleSpec?.targetTaskId,
      proposedAssigneeId: body.proposedAssigneeId ?? null,
      proposedEffectLabel: body.proposedEffectLabel?.trim() || 'نیازمند بررسی اثر زمان‌بندی/هزینه',
      scheduleSpec: body.scheduleSpec,
      linkedEstimateId: body.linkedEstimateId,
      status: 'pending_review',
      createdBy: access.user.id,
      createdAt: now,
    };
    if (item.scheduleSpec) {
      buildDecisionSchedulePreview(db, item);
    }
    db.decisions.unshift(item);

    const proj = db.projects.find((p) => p.id === body.projectId);
    if (proj && proj.managerId !== access.user.id) {
      db.notifications.unshift({
        id: `ntf_${Date.now()}_dec`,
        projectId: item.projectId,
        userId: proj.managerId,
        title: `درخواست جدید: ${item.code}`,
        body: `${access.user.fullName} «${item.title}» را جهت بررسی ثبت کرد.`,
        linkHref: `/approvals?decisionId=${item.id}`,
        category: 'decision',
        read: false,
        createdAt: now,
      });
    }
    return item;
  });

  return NextResponse.json({ decision: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    id?: string;
    projectId?: string;
    action?: 'preview' | 'approved' | 'rejected' | 'needs_revision' | 'resubmit';
    reason?: string;
    assigneeId?: string | null;
    expectedScheduleVersion?: number;
    idempotencyKey?: string;
    scheduleSpec?: ScheduleChangeSpec;
    linkedEstimateId?: string;
  };

  if (!body.id || !body.projectId) {
    return NextResponse.json({ error: 'شناسه تصمیم و پروژه الزامی است.' }, { status: 400 });
  }

  const isReview =
    body.action === 'approved' || body.action === 'rejected' || body.action === 'needs_revision';
  const access = requireProjectAccess(
    req,
    body.projectId,
    isReview ? 'approve_changes' : 'view_project', await readDatabaseAsync()
  );
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const outcome = await mutateDatabase((db) => {
    const decision = db.decisions.find((d) => d.id === body.id && d.projectId === body.projectId);
    if (!decision) return { ok: false as const, error: 'تصمیم یافت نشد.', status: 404 };

    if (body.action === 'resubmit' && (decision.createdBy !== access.user.id || decision.status !== 'needs_revision')) {
      return {ok:false as const,status:409,error:'فقط نویسنده می‌تواند درخواست برگشتی را دوباره ارسال کند.'};
    }
    if (body.scheduleSpec && (decision.reportId && decision.impactType !== 'schedule' ||
        body.action !== 'resubmit' || decision.createdBy !== access.user.id || decision.status !== 'needs_revision')) {
      return {ok:false as const, status:409, error:'تغییر برنامه فقط هنگام اصلاح درخواست زمان‌بندی مجاز است.'};
    }
    if (body.scheduleSpec) decision.scheduleSpec = body.scheduleSpec;
    if (body.linkedEstimateId !== undefined) decision.linkedEstimateId = body.linkedEstimateId;

    if (body.action === 'preview') {
      const preview = buildDecisionSchedulePreview(db, decision);
      return { ok: true as const, decision, preview };
    }

    if (body.action === 'resubmit') {
      decision.status = 'pending_review';
      decision.reviewReason = undefined;
      if (decision.scheduleSpec) buildDecisionSchedulePreview(db, decision);
      return { ok: true as const, decision };
    }

    if (isReview && body.action) {
      return reviewDecisionAction(db, {
        decisionId: decision.id,
        reviewerId: access.user.id,
        action: body.action as 'approved' | 'rejected' | 'needs_revision',
        reason: body.reason,
        assigneeId: body.assigneeId,
        expectedScheduleVersion: body.expectedScheduleVersion,
        idempotencyKey: body.idempotencyKey,
      });
    }

    return { ok: false as const, error: 'عملیات تصمیم نامعتبر است.', status: 400 };
  });

  if (!outcome.ok) {
    return NextResponse.json(
      { error: outcome.error, code: 'code' in outcome ? outcome.code : undefined },
      { status: outcome.status }
    );
  }
  return NextResponse.json(outcome);
}
