import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';

export async function PATCH(req: NextRequest) {
  const auth = requireAuth(req);
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const body = (await req.json().catch(() => ({}))) as {
    id?: string;
    markAllRead?: boolean;
    read?: boolean;
  };

  await mutateDatabase((db) => {
    if (body.markAllRead) {
      for (const n of db.notifications) {
        if (n.userId === auth.user.id) n.read = true;
      }
      return;
    }
    if (body.id) {
      const target = db.notifications.find((n) => n.id === body.id && n.userId === auth.user.id);
      if (target) target.read = body.read ?? true;
    }
  });

  return NextResponse.json({ ok: true });
}
