import { NextRequest, NextResponse } from 'next/server';
import { readDatabase } from '@/lib/db';
import {
  buildLogoutCookieHeader,
  buildSessionCookieHeader,
  getAuthenticatedUser,
  sanitizeUser,
  signSessionToken,
  verifyMutationOrigin,
} from '@/lib/auth';

export async function GET(req: NextRequest) {
  const db = readDatabase();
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

  const token = signSessionToken(existing.id);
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
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', buildLogoutCookieHeader());
  return res;
}
