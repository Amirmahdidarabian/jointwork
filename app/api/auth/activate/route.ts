import { NextRequest, NextResponse } from 'next/server';
import {
  buildSessionCookieHeader,
  checkAuthRateLimit,
  getClientRateKey,
  hashPassword,
  signSessionToken,
  validatePassword,
  validateUsername,
  verifyMutationOrigin,
} from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { hashInvitationToken } from '@/lib/projectInvitations';

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'مبدأ درخواست معتبر نیست.' }, { status: 403 });
  }
  const rate = checkAuthRateLimit(getClientRateKey(req, 'register', 'invitation'));
  if (!rate.allowed) return NextResponse.json({ error: 'کمی بعد دوباره تلاش کنید.' }, { status: 429 });
  const body = await req.json().catch(() => null);
  if (typeof body?.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.token) ||
      typeof body?.username !== 'string' || typeof body?.password !== 'string') {
    return NextResponse.json({ error: 'دعوت‌نامه یا اطلاعات ورود معتبر نیست.' }, { status: 400 });
  }
  const name = validateUsername(body.username);
  if (!name.ok) return NextResponse.json({ error: name.error }, { status: 400 });
  const password = validatePassword(body.password);
  if (!password.ok) return NextResponse.json({ error: password.error }, { status: 400 });
  const hash = hashInvitationToken(body.token);
  const outcome = await mutateDatabase((db) => {
    const invitation = db.projectInvitations?.find((item) => item.tokenHash === hash);
    const user = invitation && db.users.find((item) => item.id === invitation.userId);
    if (!invitation || !user || user.passwordHash || Date.parse(invitation.expiresAt) <= Date.now() ||
        !db.memberships.some((item) => item.projectId === invitation.projectId && item.userId === user.id)) {
      return { error: 'این دعوت‌نامه معتبر نیست یا قبلاً استفاده شده است.', status: 410 as const };
    }
    if (db.users.some((item) => item.id !== user.id &&
      [item.username?.toLowerCase(), item.email.toLowerCase()].includes(name.username))) {
      return { error: 'این نام کاربری قبلاً ثبت شده است.', status: 409 as const };
    }
    user.username = name.username;
    user.passwordHash = hashPassword(body.password);
    user.sessionVersion = 1;
    db.projectInvitations = db.projectInvitations?.filter((item) => item.userId !== user.id);
    return { id: user.id };
  });
  if ('error' in outcome) return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  const token = signSessionToken(outcome.id);
  return NextResponse.json({ ok: true }, { headers: {
    'Set-Cookie': buildSessionCookieHeader(token),
    'Cache-Control': 'no-store',
  } });
}
