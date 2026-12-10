import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { getAccessibleProjects } from '@/lib/rbac';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }
  const accessibleIds = new Set(getAccessibleProjects(auth.db, auth.user.id).map((p) => p.id));
  const notifications = auth.db.notifications.filter(
    (n) => n.userId === auth.user.id && (!n.projectId || accessibleIds.has(n.projectId))
  );
  return NextResponse.json({ notifications });
}

export async function PATCH(req: NextRequest) {
  const auth = requireAuth(req);
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: 'بدنه درخواست JSON معتبر نیست.' }, { status: 400 });
  }
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json({ error: 'ساختار بدنه درخواست نامعتبر است.' }, { status: 400 });
  }

  const body = rawBody as {
    id?: unknown;
    markAllRead?: unknown;
    read?: unknown;
  };

  if (body.markAllRead !== undefined && typeof body.markAllRead !== 'boolean') {
    return NextResponse.json({ error: 'مقدار markAllRead باید منطقی باشد.' }, { status: 400 });
  }
  if (body.read !== undefined && typeof body.read !== 'boolean') {
    return NextResponse.json({ error: 'مقدار read باید منطقی باشد.' }, { status: 400 });
  }
  if (body.id !== undefined && typeof body.id !== 'string') {
    return NextResponse.json({ error: 'شناسه اعلان نامعتبر است.' }, { status: 400 });
  }
  if (!body.markAllRead && !body.id) {
    return NextResponse.json({ error: 'شناسه اعلان یا markAllRead الزامی است.' }, { status: 400 });
  }

  await mutateDatabase((db) => {
    if (body.markAllRead) {
      for (const n of db.notifications) {
        if (n.userId === auth.user.id) n.read = true;
      }
      return;
    }
    if (body.id) {
      const target = db.notifications.find((n) => n.id === body.id && n.userId === auth.user.id);
      if (target) target.read = typeof body.read === 'boolean' ? body.read : true;
    }
  });

  return NextResponse.json({ ok: true });
}
