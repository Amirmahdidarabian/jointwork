import { NextRequest, NextResponse } from 'next/server';
import { buildLogoutCookieHeader, verifyMutationOrigin } from '@/lib/auth';

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'درخواست نامعتبر از مبدأ غیرمجاز.' }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', buildLogoutCookieHeader());
  return res;
}
