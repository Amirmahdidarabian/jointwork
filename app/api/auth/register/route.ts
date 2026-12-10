import { NextRequest, NextResponse } from 'next/server';
import { mutateDatabase } from '@/lib/db';
import {
  buildSessionCookieHeader,
  checkAuthRateLimit,
  getClientRateKey,
  hashPassword,
  sanitizeUser,
  signSessionToken,
  validatePassword,
  validateUsername,
  verifyMutationOrigin,
} from '@/lib/auth';
import type { DisciplineKey, User } from '@/lib/types';

const AVATAR_PALETTE = ['#0E7C7B', '#0F766E', '#1D4ED8', '#7C3AED', '#B45309', '#0F2537'];
const VALID_DISCIPLINES: DisciplineKey[] = ['architecture', 'civil', 'mep', 'electrical'];

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'درخواست نامعتبر از مبدأ غیرمجاز.' }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    fullName?: string;
    username?: string;
    password?: string;
    email?: string;
    jobTitle?: string;
    primaryDiscipline?: DisciplineKey;
  };

  const rate = checkAuthRateLimit(getClientRateKey(req, 'register', body.username || ''));
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `تعداد تلاش‌ها زیاد است. لطفاً ${rate.retryAfterSec} ثانیه دیگر مجدداً تلاش کنید.` },
      { status: 429 }
    );
  }

  const fullName = (body.fullName || '').trim();
  if (fullName.length < 2 || fullName.length > 80) {
    return NextResponse.json({ error: 'لطفاً نام و نام خانوادگی معتبر وارد کنید (حداقل ۲ کاراکتر).' }, { status: 400 });
  }

  const usernameCheck = validateUsername(body.username || '');
  if (!usernameCheck.ok) {
    return NextResponse.json({ error: usernameCheck.error }, { status: 400 });
  }
  const username = usernameCheck.username;

  const passwordCheck = validatePassword(body.password || '');
  if (!passwordCheck.ok) {
    return NextResponse.json({ error: passwordCheck.error }, { status: 400 });
  }

  const rawEmail = (body.email || '').trim().toLowerCase();
  if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    return NextResponse.json({ error: 'فرمت ایمیل واردشده معتبر نیست.' }, { status: 400 });
  }

  const jobTitle = (body.jobTitle || '').trim().slice(0, 60) || 'مدیر پروژه';
  const primaryDiscipline: DisciplineKey =
    body.primaryDiscipline && VALID_DISCIPLINES.includes(body.primaryDiscipline)
      ? body.primaryDiscipline
      : 'architecture';

  const outcome = await mutateDatabase((db) => {
    const duplicateUsername = db.users.some(
      (u) => (u.username || '').toLowerCase() === username
    );
    if (duplicateUsername) {
      return { error: 'این نام کاربری قبلاً ثبت شده است؛ لطفاً نام کاربری دیگری انتخاب کنید.', status: 409 as const };
    }
    if (rawEmail) {
      const duplicateEmail = db.users.some((u) => (u.email || '').toLowerCase() === rawEmail);
      if (duplicateEmail) {
        return { error: 'این ایمیل قبلاً در سامانه ثبت شده است.', status: 409 as const };
      }
    }

    const now = new Date().toISOString();
    const id = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const initials =
      fullName
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0] || '')
        .join('') || username.slice(0, 2).toUpperCase();
    const avatarColor = AVATAR_PALETTE[db.users.length % AVATAR_PALETTE.length];

    const isFirstUser = db.users.length === 0;
    const newUser: User = {
      id,
      username,
      passwordHash: hashPassword(body.password!),
      fullName,
      email: rawEmail || `${username}@jointwork.local`,
      phone: '',
      jobTitle,
      primaryDiscipline,
      avatarInitials: initials,
      avatarColor,
      weeklyCapacityHours: 40,
      isSystemAdmin: isFirstUser,
      isFinanceReviewer: false,
      sessionVersion: 1,
      createdAt: now,
    };

    db.users.push(newUser);
    db.activityEvents.unshift({
      id: `act_${Date.now()}_reg`,
      userId: newUser.id,
      category: 'auth',
      actionLabel: 'ساخت حساب کاربری جدید و ورود به پنل',
      outcome: 'success',
      source: 'server_observed',
      verificationStatus: 'verified',
      detail: `حساب کاربری @${username} با رمز عبور رمزنگاری‌شده ایجاد شد.`,
      createdAt: now,
    });

    return { user: newUser };
  });

  if ('error' in outcome) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }

  const token = signSessionToken(outcome.user.id, Date.now(), outcome.user.sessionVersion ?? 1);
  const res = NextResponse.json(
    {
      authenticated: true,
      user: sanitizeUser(outcome.user),
      token,
    },
    { status: 201 }
  );
  res.headers.set('Set-Cookie', buildSessionCookieHeader(token));
  return res;
}
