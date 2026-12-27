import { readDatabaseAsync } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import type { DelayInvestigation } from '@/lib/types';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    projectId?: string;
    taskId?: string;
    causeSummary?: string;
    responsibleUserId?: string | null;
    isUnknownCause?: boolean;
    confirm?: boolean;
    linkedActivityIds?: string[];
    linkedReportIds?: string[];
  };

  if (!body.projectId || !body.taskId) {
    return NextResponse.json({ error: 'شناسه پروژه و فعالیت الزامی است.' }, { status: 400 });
  }

  const access = requireProjectAccess(req, body.projectId, 'view_activity_logs', await readDatabaseAsync());
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  if (body.confirm && (!body.causeSummary || body.causeSummary.trim().length < 4)) {
    return NextResponse.json(
      { error: 'برای تأیید نهایی بررسی علت تأخیر، ثبت شرح علت (یا انتخاب علت نامشخص) الزامی است.' },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();

  const saved = await mutateDatabase((db) => {
    const task = db.tasks.find((t) => t.id === body.taskId && t.projectId === body.projectId);
    if (!task) return null;

    let inv: DelayInvestigation | undefined = db.delayInvestigations.find(
      (d) => d.taskId === task.id && d.projectId === body.projectId
    );

    const summary = body.isUnknownCause
      ? body.causeSummary?.trim() || 'علت نامشخص — شواهد کافی برای تعیین مسئولیت تأخیر موجود نیست.'
      : body.causeSummary?.trim() || '';

    if (inv) {
      inv.causeSummary = summary;
      inv.responsibleUserId = body.isUnknownCause ? null : body.responsibleUserId ?? null;
      inv.isUnknownCause = Boolean(body.isUnknownCause);
      if (Array.isArray(body.linkedActivityIds)) {
        inv.linkedActivityIds = body.linkedActivityIds;
      }
      if (body.confirm) {
        inv.status = 'confirmed';
        inv.confirmedBy = access.user.id;
        inv.confirmedAt = now;
      }
      inv.updatedAt = now;
    } else {
      inv = {
        id: `dly_${Date.now()}`,
        projectId: body.projectId!,
        taskId: task.id,
        status: body.confirm ? 'confirmed' : 'open',
        causeSummary: summary,
        responsibleUserId: body.isUnknownCause ? null : body.responsibleUserId ?? null,
        isUnknownCause: Boolean(body.isUnknownCause),
        linkedActivityIds: body.linkedActivityIds ?? [],
        confirmedBy: body.confirm ? access.user.id : undefined,
        confirmedAt: body.confirm ? now : undefined,
        updatedAt: now,
      };
      db.delayInvestigations.unshift(inv);
    }

    if (Array.isArray(body.linkedReportIds)) {
      inv.linkedReportIds = db.reports.filter(r => r.projectId === task.projectId && body.linkedReportIds!.includes(r.id)).map(r => r.id);
    }
    if (body.confirm) {
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_dly`,
        projectId: body.projectId!,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'delay_confirmed',
        title: 'تأیید رسمی نتیجه بررسی علت تأخیر',
        referenceLabel: task.title,
        afterValue: inv.isUnknownCause ? 'علت نامشخص' : inv.causeSummary.slice(0, 80),
        sourceTaskId: task.id,
        createdAt: now,
      });
    }

    return inv;
  });

  if (!saved) return NextResponse.json({ error: 'فعالیت مرتبط یافت نشد.' }, { status: 404 });
  return NextResponse.json({ investigation: saved });
}
