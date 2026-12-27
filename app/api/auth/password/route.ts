import { readDatabaseAsync } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { mutateDatabase } from '@/lib/db';
import {
  buildSessionCookieHeader,
  hashPassword,
  requireAuth,
  signSessionToken,
  validatePassword,
  verifyPassword,
} from '@/lib/auth';

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const body = (await req.json().catch(() => ({}))) as {
    currentPassword?: string;
    newPassword?: string;
  };

  if (!body.currentPassword || !verifyPassword(body.currentPassword, auth.user.passwordHash)) {
    return NextResponse.json({ error: 'رمز عبور فعلی نادرست است.' }, { status: 400 });
  }

  const pwCheck = validatePassword(body.newPassword || '');
  if (!pwCheck.ok) {
    return NextResponse.json({ error: pwCheck.error }, { status: 400 });
  }

  const updatedVersion = await mutateDatabase((db) => {
    const user = db.users.find((u) => u.id === auth.user.id);
    if (!user) return null;
    user.passwordHash = hashPassword(body.newPassword!);
    user.sessionVersion = (user.sessionVersion ?? 1) + 1;
    db.activityEvents.unshift({
      id: `act_${Date.now()}_pw`,
      userId: user.id,
      category: 'auth',
      actionLabel: 'تغییر رمز عبور حساب کاربری',
      outcome: 'success',
      source: 'server_observed',
      verificationStatus: 'verified',
      detail: 'رمز عبور کاربر با موفقیت تغییر یافت و نشست‌های قبلی باطل شدند.',
      createdAt: new Date().toISOString(),
    });
    return user.sessionVersion;
  });

  if (!updatedVersion) {
    return NextResponse.json({ error: 'حساب کاربری یافت نشد.' }, { status: 404 });
  }

  const token = signSessionToken(auth.user.id, Date.now(), updatedVersion);
  const res = NextResponse.json({ ok: true, token });
  res.headers.set('Set-Cookie', buildSessionCookieHeader(token));
  return res;
}
