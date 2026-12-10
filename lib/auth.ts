import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import { readDatabase } from './db';
import type { DatabaseState, PermissionKey, User } from './types';
import { hasProjectPermission } from './rbac';

const globalForAuth = globalThis as unknown as {
  __jointworkSessionSecret?: string;
  __jointworkAuthRateMap?: Map<string, { count: number; resetAt: number }>;
};

const SESSION_MAX_AGE_SEC = 604800; // 7 days
const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_SEC * 1000;
const RATE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const RATE_MAX_ATTEMPTS = 25;

function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  if (!globalForAuth.__jointworkSessionSecret) {
    globalForAuth.__jointworkSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForAuth.__jointworkSessionSecret;
}

export const SESSION_COOKIE_NAME = 'jw_session';

/**
 * Strips server-only credential fields (passwordHash) before sending a User object to any client.
 */
export function sanitizeUser(user: User): User {
  const safe = { ...user };
  delete safe.passwordHash;
  return safe;
}

/**
 * Minimizes peer contact PII (email/phone) when returning project colleagues to non-managers.
 */
export function sanitizeUserForPeer(user: User, includeContact: boolean): User {
  const safe = sanitizeUser(user);
  if (!includeContact) {
    safe.email = '';
    safe.phone = '';
  }
  return safe;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateUsername(
  raw: string
): { ok: true; username: string } | { ok: false; error: string } {
  const username = normalizeUsername(raw || '');
  if (username.length < 3 || username.length > 32) {
    return {
      ok: false,
      error: 'نام کاربری باید بین ۳ تا ۳۲ کاراکتر باشد.',
    };
  }
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(username)) {
    return {
      ok: false,
      error: 'نام کاربری فقط می‌تواند شامل حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط (_) باشد و با حرف یا عدد شروع شود.',
    };
  }
  return { ok: true, username };
}

export function validatePassword(
  raw: string
): { ok: true } | { ok: false; error: string } {
  if (typeof raw !== 'string' || raw.length < 8) {
    return {
      ok: false,
      error: 'رمز عبور باید حداقل ۸ کاراکتر باشد.',
    };
  }
  if (raw.length > 128) {
    return {
      ok: false,
      error: 'رمز عبور نباید بیشتر از ۱۲۸ کاراکتر باشد.',
    };
  }
  return { ok: true };
}

/**
 * Server-side password hashing using Node crypto.scryptSync with a unique 16-byte random salt.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(
  password: string,
  storedHash: string | undefined | null
): boolean {
  if (!password || !storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function checkAuthRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  if (!globalForAuth.__jointworkAuthRateMap) {
    globalForAuth.__jointworkAuthRateMap = new Map();
  }
  const map = globalForAuth.__jointworkAuthRateMap;
  const now = Date.now();
  // Prune expired buckets opportunistically
  if (map.size > 500) {
    for (const [k, v] of map.entries()) {
      if (v.resetAt <= now) map.delete(k);
    }
  }
  const entry = map.get(key);
  if (!entry || entry.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= RATE_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function getClientRateKey(req: NextRequest, scope: string, identifier = ''): string {
  const trustProxy = process.env.TRUST_PROXY === 'true';
  const ip = trustProxy
    ? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip')?.trim() ||
      'proxy'
    : 'direct';
  return `${scope}:${ip}:${normalizeUsername(identifier)}`;
}

export function signSessionToken(
  userId: string,
  nowMs = Date.now(),
  sessionVersion = 1
): string {
  const issuedAt = nowMs.toString(36);
  const sv = Math.max(1, Math.floor(sessionVersion)).toString(36);
  const payload = `${userId}.${issuedAt}.${sv}`;
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionTokenPayload(
  token: string | undefined | null,
  nowMs = Date.now()
): { userId: string; sessionVersion: number } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  let userId = '';
  let issuedAt = '';
  let svStr = '1';
  let sig = '';
  let payload = '';

  if (parts.length === 4) {
    [userId, issuedAt, svStr, sig] = parts;
    payload = `${userId}.${issuedAt}.${svStr}`;
  } else if (parts.length === 3) {
    [userId, issuedAt, sig] = parts;
    payload = `${userId}.${issuedAt}`;
  } else {
    return null;
  }

  if (!userId || !issuedAt || !svStr || !sig) return null;

  const issuedMs = Number.parseInt(issuedAt, 36);
  const sessionVersion = Number.parseInt(svStr, 36);
  if (
    !Number.isFinite(issuedMs) ||
    !Number.isFinite(sessionVersion) ||
    sessionVersion < 1 ||
    nowMs - issuedMs > SESSION_MAX_AGE_MS ||
    issuedMs - nowMs > 60_000
  ) {
    return null;
  }

  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return { userId, sessionVersion };
}

export function verifySessionToken(
  token: string | undefined | null,
  nowMs = Date.now()
): string | null {
  return verifySessionTokenPayload(token, nowMs)?.userId ?? null;
}

/**
 * Extracts and verifies the authenticated user from Authorization: Bearer header
 * or signed HttpOnly cookie, enforcing per-user sessionVersion revocation.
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

  const verified = verifySessionTokenPayload(token);
  if (!verified) return null;
  const user = store.users.find((u) => u.id === verified.userId);
  if (!user) return null;
  const currentVersion = user.sessionVersion ?? 1;
  if (verified.sessionVersion !== currentVersion) return null;
  return user;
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

export function requireAuth(
  req: NextRequest,
  db?: DatabaseState
): { user: User; db: DatabaseState } | { errorStatus: number; errorMessage: string } {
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
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=${SESSION_MAX_AGE_SEC}`;
}

export function buildLogoutCookieHeader(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=0`;
}
