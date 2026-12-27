import { readDatabaseAsync } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { mutateDatabase } from '@/lib/db';
import {
  buildLogoutCookieHeader,
  getAuthenticatedUser,
  verifyMutationOrigin,
} from '@/lib/auth';

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'درخواست نامعتبر از مبدأ غیرمجاز.' }, { status: 403 });
  }
  const existing = getAuthenticatedUser(req, await readDatabaseAsync());
  if (existing) {
    await mutateDatabase((db) => {
      const target = db.users.find((u) => u.id === existing.id);
      if (target) {
        target.sessionVersion = (target.sessionVersion ?? 1) + 1;
      }
    });
  }
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', buildLogoutCookieHeader());
  return res;
}
