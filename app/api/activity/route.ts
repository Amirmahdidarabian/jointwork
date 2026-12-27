import { readDatabaseAsync } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { hasProjectPermission } from '@/lib/rbac';
import type { ActivitySource, UserActivityEvent } from '@/lib/types';

// Strictly sanitize detail string so credentials/tokens are never stored
function sanitizeActivityDetail(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, '[REDACTED]')
    .replace(/password\s*[:=]\s*\S+/gi, '[REDACTED]')
    .replace(/token\s*[:=]\s*\S+/gi, '[REDACTED]')
    .slice(0, 320);
}

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const { user, db } = auth;
  const { searchParams } = new URL(req.url);
  const projectId = searchParams.get('projectId') || undefined;

  const events = db.activityEvents.filter((ev) => {
    if (projectId && ev.projectId !== projectId) return false;
    if (ev.userId === user.id) return true;
    if (ev.projectId) {
      return hasProjectPermission(db, user.id, ev.projectId, 'view_activity_logs');
    }
    return db.memberships.some(
      (m) =>
        m.userId === user.id &&
        hasProjectPermission(db, user.id, m.projectId, 'view_activity_logs')
    );
  });

  return NextResponse.json({ activityEvents: events });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const body = (await req.json().catch(() => ({}))) as {
    projectId?: string;
    category?: UserActivityEvent['category'];
    actionLabel?: string;
    outcome?: UserActivityEvent['outcome'];
    source?: ActivitySource;
    referenceType?: UserActivityEvent['referenceType'];
    referenceId?: string;
    detail?: string;
  };

  if (!body.actionLabel?.trim()) {
    return NextResponse.json({ error: 'شرح رویداد فعالیت الزامی است.' }, { status: 400 });
  }

  if (body.projectId && !hasProjectPermission(auth.db, auth.user.id, body.projectId, 'view_project')) {
    return NextResponse.json(
      { error: 'شما مجوز ثبت رویداد برای این پروژه را ندارید.' },
      { status: 403 }
    );
  }

  // Client-submitted events can ONLY be browser_observed or user_reported (never spoof server_observed!)
  const safeSource: ActivitySource =
    body.source === 'browser_observed' ? 'browser_observed' : 'user_reported';

  const isOutageReport = safeSource === 'user_reported' || body.category === 'outage_report';

  const created = await mutateDatabase((db) => {
    const rec: UserActivityEvent = {
      id: `act_${Date.now()}`,
      projectId: body.projectId || undefined,
      userId: auth.user.id,
      category: body.category || (isOutageReport ? 'outage_report' : 'connection'),
      actionLabel: sanitizeActivityDetail(body.actionLabel!.trim()),
      outcome: isOutageReport ? 'unknown' : body.outcome || 'failed',
      source: safeSource,
      // Critical policy: client-submitted events are NEVER trusted as server-verified
      verificationStatus: 'unknown',
      referenceType: body.referenceType,
      referenceId: body.referenceId,
      detail: sanitizeActivityDetail(
        body.detail?.trim() ||
          (isOutageReport
            ? 'گزارش‌شده توسط کاربر — وضعیت تأیید قطعی سامانه: نامشخص (عدم مشاهده مستقیم توسط سرور).'
            : 'تغییر وضعیت اتصال مشاهده‌شده در مرورگر — بدون تأیید سمت سرور.')
      ),
      createdAt: new Date().toISOString(),
    };
    db.activityEvents.unshift(rec);
    return rec;
  });

  return NextResponse.json({ activityEvent: created }, { status: 201 });
}
