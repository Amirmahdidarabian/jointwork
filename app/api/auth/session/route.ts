import { NextRequest, NextResponse } from 'next/server';
import { mutateDatabase, readDatabase } from '@/lib/db';
import {
  buildSessionCookieHeader,
  getAuthenticatedUser,
  signSessionToken,
  verifyMutationOrigin,
} from '@/lib/auth';

export async function GET(req: NextRequest) {
  const db = readDatabase();
  const existing = getAuthenticatedUser(req, db);
  const user = existing ?? db.users.find((u) => u.id === 'usr_amiri') ?? db.users[0];
  const token = signSessionToken(user.id);

  const accounts = db.users.map((u) => ({
    id: u.id,
    fullName: u.fullName,
    jobTitle: u.jobTitle,
    email: u.email,
    avatarInitials: u.avatarInitials,
    avatarColor: u.avatarColor,
  }));

  const res = NextResponse.json({ user, token, accounts });
  res.headers.set('Set-Cookie', buildSessionCookieHeader(token));
  return res;
}

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'درخواست نامعتبر از مبدأ غیرمجاز.' }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as { userId?: string };
  if (!body.userId) {
    return NextResponse.json({ error: 'شناسه کاربر ارسال نشده است.' }, { status: 400 });
  }

  const target = await mutateDatabase((db) => {
    const found = db.users.find((u) => u.id === body.userId);
    if (!found) return null;
    const now = new Date().toISOString();
    const firstProj = db.memberships.find((m) => m.userId === found.id)?.projectId;
    db.activityEvents.unshift({
      id: `act_${Date.now()}_auth`,
      projectId: firstProj,
      userId: found.id,
      category: 'auth',
      actionLabel: 'ورود و تغییر نشست کاربری',
      outcome: 'success',
      source: 'server_observed',
      verificationStatus: 'verified',
      detail: `نشست احراز هویت برای ${found.fullName} با توکن امضاشده برقرار شد.`,
      createdAt: now,
    });
    return found;
  });

  if (!target) {
    return NextResponse.json({ error: 'کاربر مورد نظر یافت نشد.' }, { status: 404 });
  }

  const token = signSessionToken(target.id);
  const res = NextResponse.json({ user: target, token });
  res.headers.set('Set-Cookie', buildSessionCookieHeader(token));
  return res;
}
