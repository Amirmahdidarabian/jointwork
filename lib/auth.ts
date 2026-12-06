import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import { readDatabase } from './db';
import type { DatabaseState, PermissionKey, User } from './types';
import { hasProjectPermission } from './rbac';

const globalForAuth = globalThis as unknown as { __jointworkSessionSecret?: string };

function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (globalForAuth.__jointworkSessionSecret) {
    return globalForAuth.__jointworkSessionSecret;
  }
  const secretDir = path.join(process.cwd(), '.jointwork-data');
  const secretFile = path.join(secretDir, '.session-secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) {
        globalForAuth.__jointworkSessionSecret = existing;
        return existing;
      }
    }
    fs.mkdirSync(secretDir, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    globalForAuth.__jointworkSessionSecret = generated;
    return generated;
  } catch {
    const generated = crypto.randomBytes(32).toString('hex');
    globalForAuth.__jointworkSessionSecret = generated;
    return generated;
  }
}

export const SESSION_COOKIE_NAME = 'jw_session';

export function signSessionToken(userId: string): string {
  const issuedAt = Date.now().toString(36);
  const payload = `${userId}.${issuedAt}`;
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [userId, issuedAt, sig] = parts;
  if (!userId || !issuedAt || !sig) return null;
  const payload = `${userId}.${issuedAt}`;
  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return userId;
}

/**
 * Extracts and verifies the authenticated user from Authorization: Bearer header
 * or signed HttpOnly cookie. Falls back to default project manager ONLY when explicitly
 * requesting bootstrap session info on GET /api/auth/session, never bypassing RBAC.
 */
export function getAuthenticatedUser(req: NextRequest, db?: DatabaseState): User | null {
  const store = db ?? readDatabase();
  const authHeader = req.headers.get('authorization');
  let token: string | undefined;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  }

  const userId = verifySessionToken(token);
  if (!userId) return null;
  return store.users.find((u) => u.id === userId) ?? null;
}

/**
 * Validates same-origin / X-Requested-With on cookie-authenticated mutations.
 */
export function verifyMutationOrigin(req: NextRequest): boolean {
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) return true;
  if (req.headers.get('x-requested-with') === 'Jointwork') return true;
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (!origin || !host) return true;
  try {
    const parsed = new URL(origin);
    return parsed.host === host;
  } catch {
    return false;
  }
}

export function requireAuth(req: NextRequest, db?: DatabaseState): { user: User; db: DatabaseState } | { errorStatus: number; errorMessage: string } {
  const store = db ?? readDatabase();
  if (req.method !== 'GET' && req.method !== 'HEAD' && !verifyMutationOrigin(req)) {
    return { errorStatus: 403, errorMessage: 'درخواست نامعتبر از مبدأ غیرمجاز.' };
  }
  const user = getAuthenticatedUser(req, store);
  if (!user) {
    return { errorStatus: 401, errorMessage: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' };
  }
  return { user, db: store };
}

export function requireProjectAccess(
  req: NextRequest,
  projectId: string,
  permission: PermissionKey,
  db?: DatabaseState
): { user: User; db: DatabaseState } | { errorStatus: number; errorMessage: string } {
  const auth = requireAuth(req, db);
  if ('errorStatus' in auth) return auth;
  if (!hasProjectPermission(auth.db, auth.user.id, projectId, permission)) {
    return {
      errorStatus: 403,
      errorMessage: 'شما مجوز لازم برای انجام این عملیات در این پروژه را ندارید.',
    };
  }
  return auth;
}

export function buildSessionCookieHeader(token: string): string {
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=604800`;
}
