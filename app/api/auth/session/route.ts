import { NextRequest, NextResponse } from 'next/server';
import { mutateDatabase, readDatabaseAsync } from '@/lib/db';
import {
  buildLogoutCookieHeader,
  buildSessionCookieHeader,
  getAuthenticatedUser,
  sanitizeUser,
  signSessionToken,
  verifyMutationOrigin,
} from '@/lib/auth';

export async function GET(req: NextRequest) {
  const db = await readDatabaseAsync();
  const hasAnyUsers = db.users.some((u) => Boolean(u.passwordHash));
  const existing = getAuthenticatedUser(req, db);

  if (!existing) {
    return NextResponse.json({
      authenticated: false,
      user: null,
      token: null,
      hasAnyUsers,
    });
  }

  const token = signSessionToken(existing.id, Date.now(), existing.sessionVersion ?? 1);
  const res = NextResponse.json({
    authenticated: true,
    user: sanitizeUser(existing),
    token,
    hasAnyUsers,
  });
  res.headers.set('Set-Cookie', buildSessionCookieHeader(token));
  return res;
}

export async function DELETE(req: NextRequest) {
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
