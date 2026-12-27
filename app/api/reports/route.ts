import { readDatabaseAsync } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { reviewReportAction, submitReportForReview } from '@/lib/approvals';
import { hasProjectPermission } from '@/lib/rbac';
import type { Report, ReportAttachment } from '@/lib/types';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    projectId?: string;
    title?: string;
    reportType?: string;
    summary?: string;
    sourceType?: 'meeting' | 'chat_voice' | 'manual';
    sourceMeetingId?: string;
    attachments?: ReportAttachment[];
    submitToRecipientId?: string;
  };

  if (!body.projectId || !body.title?.trim()) {
    return NextResponse.json({ error: 'پروژه و عنوان گزارش الزامی است.' }, { status: 400 });
  }
  const access = requireProjectAccess(req, body.projectId, 'view_project', await readDatabaseAsync());
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const outcome = await mutateDatabase((db) => {
    const now = new Date().toISOString();
    const report: Report = {
      id: `rep_${Date.now()}`,
      projectId: body.projectId!,
      title: body.title!.trim(),
      reportType: body.reportType?.trim() || 'گزارش فنی',
      summary: body.summary?.trim() || '',
      authorId: access.user.id,
      recipientId: null,
      status: 'draft',
      version: 1,
      sourceType: body.sourceType || (body.sourceMeetingId ? 'meeting' : 'manual'),
      sourceMeetingId: body.sourceMeetingId,
      attachments: body.attachments ?? [],
      reviewHistory: [],
      versions: [
        {
          version: 1,
          title: body.title!.trim(),
          summary: body.summary?.trim() || '',
          savedAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    db.reports.unshift(report);

    if (body.submitToRecipientId) {
      const sub = submitReportForReview(db, {
        reportId: report.id,
        actorId: access.user.id,
        recipientId: body.submitToRecipientId,
      });
      if (!sub.ok) { db.reports.shift(); return sub; }
    }

    db.activityEvents.unshift({
      id: `act_${Date.now()}_rep`,
      projectId: report.projectId,
      userId: access.user.id,
      category: 'submission',
      actionLabel: `ثبت گزارش «${report.title}»`,
      outcome: 'success',
      source: 'server_observed',
      verificationStatus: 'verified',
      referenceType: 'report',
      referenceId: report.id,
      detail: body.submitToRecipientId ? 'گزارش ثبت و برای بررسی ارسال شد.' : 'پیش‌نویس گزارش ذخیره شد.',
      createdAt: now,
    });

    return { ok: true as const, report };
  });

  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }
  return NextResponse.json({ report: outcome.report }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    id?: string;
    projectId?: string;
    action?: 'edit' | 'submit' | 'review';
    title?: string;
    reportType?: string;
    summary?: string;
    attachments?: ReportAttachment[];
    recipientId?: string;
    reviewAction?: 'approved' | 'rejected' | 'needs_revision';
    reason?: string;
  };

  if (!body.id || !body.projectId) {
    return NextResponse.json({ error: 'شناسه گزارش و پروژه الزامی است.' }, { status: 400 });
  }

  const access = requireProjectAccess(
    req,
    body.projectId,
    body.action === 'review' ? 'approve_changes' : 'view_project', await readDatabaseAsync()
  );
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const outcome = await mutateDatabase((db) => {
    if (body.action === 'submit') {
      if (!body.recipientId) {
        return { ok: false as const, error: 'گیرنده بررسی گزارش را انتخاب کنید.', status: 400 };
      }
      const res = submitReportForReview(db, {
        reportId: body.id!,
        projectId: body.projectId!,
        actorId: access.user.id,
        recipientId: body.recipientId,
      });
      if (res.ok) {
        db.activityEvents.unshift({
          id: `act_${Date.now()}_rsub`,
          projectId: body.projectId!,
          userId: access.user.id,
          category: 'submission',
          actionLabel: `ارسال گزارش «${res.report.title}» برای بررسی`,
          outcome: 'success',
          source: 'server_observed',
          verificationStatus: 'verified',
          referenceType: 'report',
          referenceId: res.report.id,
          detail: `نسخه ${res.report.version} گزارش ارسال شد.`,
          createdAt: new Date().toISOString(),
        });
      }
      return res;
    }

    if (body.action === 'review') {
      if (!body.reviewAction) {
        return { ok: false as const, error: 'نوع تصمیم بررسی الزامی است.', status: 400 };
      }
      return reviewReportAction(db, {
        reportId: body.id!,
        projectId: body.projectId!,
        reviewerId: access.user.id,
        action: body.reviewAction,
        reason: body.reason,
      });
    }

    const report = db.reports.find((r) => r.id === body.id && r.projectId === body.projectId);
    if (!report) return { ok: false as const, error: 'گزارش یافت نشد.', status: 404 };
    const canManageApproval = hasProjectPermission(
      db,
      access.user.id,
      body.projectId!,
      'approve_changes'
    );
    if (report.authorId !== access.user.id && !canManageApproval) {
      return {
        ok: false as const,
        error: 'فقط نویسنده گزارش یا مدیر دارای مجوز تأیید می‌تواند این گزارش را ویرایش کند.',
        status: 403,
      };
    }
    if (report.status === 'approved' || report.status === 'pending_review') {
      return {
        ok: false as const,
        error:
          report.status === 'approved'
            ? 'گزارش تأییدشده غیرقابل ویرایش است؛ برای تغییرات جدید گزارش تازه ثبت کنید.'
            : 'گزارش در وضعیت «در انتظار بررسی» قفل است و تا زمان اعلام نتیجه قابل ویرایش نیست.',
        status: 409,
      };
    }
    if (body.title?.trim()) report.title = body.title.trim();
    if (body.reportType?.trim()) report.reportType = body.reportType.trim();
    if (body.summary !== undefined) report.summary = body.summary.trim();
    if (body.attachments) report.attachments = body.attachments;
    report.updatedAt = new Date().toISOString();
    return { ok: true as const, report };
  });

  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }
  return NextResponse.json({ report: outcome.report });
}
