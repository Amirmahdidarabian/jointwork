import { NextRequest, NextResponse } from 'next/server';
import { mutateDatabase } from '@/lib/db';
import {
  buildSessionCookieHeader,
  checkAuthRateLimit,
  getClientRateKey,
  normalizeUsername,
  sanitizeUser,
  signSessionToken,
  verifyMutationOrigin,
  verifyPassword,
} from '@/lib/auth';

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'درخواست نامعتبر از مبدأ غیرمجاز.' }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    username?: string;
    password?: string;
  };

  const identifier = normalizeUsername(body.username || '');
  const password = typeof body.password === 'string' ? body.password : '';

  if (!identifier || !password) {
    return NextResponse.json(
      { error: 'لطفاً نام کاربری و رمز عبور خود را وارد کنید.' },
      { status: 400 }
    );
  }

  const rate = checkAuthRateLimit(getClientRateKey(req, 'login', identifier));
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `تعداد تلاش‌های ناموفق زیاد است. لطفاً ${rate.retryAfterSec} ثانیه صبر کنید.` },
      { status: 429 }
    );
  }

  const foundUser = await mutateDatabase((db) => {
    const found = db.users.find(
      (u) =>
        (u.username && u.username.toLowerCase() === identifier) ||
        (u.email && u.email.toLowerCase() === identifier)
    );
    if (!found || !verifyPassword(password, found.passwordHash)) {
      return null;
    }

    const now = new Date().toISOString();
    const firstProj = db.memberships.find((m) => m.userId === found.id)?.projectId;
    db.activityEvents.unshift({
      id: `act_${Date.now()}_login`,
      projectId: firstProj,
      userId: found.id,
      category: 'auth',
      actionLabel: 'ورود به حساب کاربری',
      outcome: 'success',
      source: 'server_observed',
      verificationStatus: 'verified',
      detail: `ورود موفق کاربر ${found.fullName} (@${found.username || found.email}) به پنل شخصی.`,
      createdAt: now,
    });
    return found;
  });

  if (!foundUser) {
    return NextResponse.json(
      { error: 'نام کاربری یا رمز عبور نادرست است.' },
      { status: 401 }
    );
  }

  const token = signSessionToken(foundUser.id, Date.now(), foundUser.sessionVersion ?? 1);
  const res = NextResponse.json({
    authenticated: true,
    user: sanitizeUser(foundUser),
    token,
  });
  res.headers.set('Set-Cookie', buildSessionCookieHeader(token));
  return res;
}
