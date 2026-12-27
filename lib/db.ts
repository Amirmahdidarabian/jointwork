import { postgresEnabled, readPostgres, updatePostgres } from './postgres';
import { organizationTeams } from './projectOrganization';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseState } from './types';
import { createCleanProductionDatabase } from './seed';
import { createDefaultBimLibrary } from './bimLibrary';
import { createDefaultCoordinateSystem } from './bimCoordinates';
import { parseAudioDurationSecFromBuffer } from './audioDuration';
import { areUnitsEquivalent } from './units';

export const DATA_DIR = path.resolve(process.cwd(), '.jointwork-data');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const LOCK_PATH = path.join(DATA_DIR, 'db.lock');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const TEMP_UPLOADS_DIR = path.join(UPLOADS_DIR, '.tmp');

export const CURRENT_SCHEMA_VERSION = 2;
const LOCK_STALE_MS = 30_000;
const LOCK_TIMEOUT_MS = 10_000;

// Track locks held by the current process to prevent self-deadlock on nested calls
const globalForLocks = globalThis as unknown as {
  __jwHeldLocks?: Set<string>;
  __jwDbQueue?: Promise<unknown>;
};
function getHeldLocks(): Set<string> {
  if (!globalForLocks.__jwHeldLocks) {
    globalForLocks.__jwHeldLocks = new Set<string>();
  }
  return globalForLocks.__jwHeldLocks;
}

const SLEEP_ARRAY = new Int32Array(new SharedArrayBuffer(4));
function sleepSyncMs(ms: number): void {
  Atomics.wait(SLEEP_ARRAY, 0, 0, Math.max(1, ms));
}

function sleepAsyncMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ensureStorageDirs(): void {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function createUniqueStorageKey(prefix: string, ext = ''): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '_') || 'file';
  const cleanExt = ext.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const uid = crypto.randomUUID();
  return cleanExt ? `${cleanPrefix}_${uid}.${cleanExt}` : `${cleanPrefix}_${uid}`;
}

export function resolveSafeUploadPath(storageKey: string, uploadsDir = UPLOADS_DIR): string {
  fs.mkdirSync(uploadsDir, { recursive: true });
  const safeName = path.basename(storageKey).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = path.resolve(uploadsDir, safeName);
  if (!resolved.startsWith(uploadsDir + path.sep)) {
    throw new Error('مسیر فایل نامعتبر است.');
  }
  return resolved;
}

export function saveUploadedBuffer(storageKey: string, buffer: Buffer): string {
  const safeName = path.basename(storageKey).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = resolveSafeUploadPath(safeName);
  const tmpPath = `${resolved}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, resolved);
  return safeName;
}

/**
 * Atomically promotes a streamed temporary upload file into the private uploads directory
 * without reading the file back into memory.
 */
export function promoteTempUploadToStorage(tempPath: string, storageKey: string): string {
  const safeName = path.basename(storageKey).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = resolveSafeUploadPath(safeName);
  try {
    fs.renameSync(tempPath, resolved);
  } catch (err) {
    // Handle cross-device rename gracefully if tempDir was on another mount
    if ((err as NodeJS.ErrnoException)?.code === 'EXDEV') {
      const tmpDest = `${resolved}.${process.pid}.${crypto.randomUUID()}.tmp`;
      fs.copyFileSync(tempPath, tmpDest);
      fs.renameSync(tmpDest, resolved);
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // Ignore
      }
    } else {
      throw err;
    }
  }
  return safeName;
}

export function readUploadedBuffer(storageKey: string): Buffer | null {
  ensureStorageDirs();
  const resolved = resolveSafeUploadPath(storageKey);
  if (!fs.existsSync(resolved)) return null;
  return fs.readFileSync(resolved);
}

export function openUploadedFileStream(
  storageKey: string,
  range?: { start: number; end: number }
): { stream: fs.ReadStream; size: number; filePath: string } | null {
  ensureStorageDirs();
  const resolved = resolveSafeUploadPath(storageKey);
  if (!fs.existsSync(resolved)) return null;
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) return null;
  const stream = range
    ? fs.createReadStream(resolved, { start: range.start, end: range.end })
    : fs.createReadStream(resolved);
  return { stream, size: stat.size, filePath: resolved };
}

export function deleteUploadedBuffer(storageKey: string | undefined | null): boolean {
  if (!storageKey) return false;
  try {
    const resolved = resolveSafeUploadPath(storageKey);
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function tryAcquireLockOnce(lockPath: string): 'acquired' | 'busy' | 'retry_now' {
  try {
    const fd = fs.openSync(lockPath, 'wx', 0o600);
    try {
      fs.writeSync(fd, `${process.pid}:${Date.now()}\n`);
    } finally {
      fs.closeSync(fd);
    }
    return 'acquired';
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== 'EEXIST') throw err;
    try {
      const st = fs.statSync(lockPath);
      if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
        fs.unlinkSync(lockPath);
        return 'retry_now';
      }
    } catch {
      return 'retry_now';
    }
    return 'busy';
  }
}

/**
 * Synchronous cross-process advisory lock with re-entrancy guard (never deadlocks
 * if the same process already holds this lock), bounded timeout, and stale-lock recovery.
 */
export function withFileLockSync<T>(
  lockPath: string,
  fn: () => T,
  timeoutMs = LOCK_TIMEOUT_MS
): T {
  const normalizedLock = path.resolve(lockPath);
  const held = getHeldLocks();
  if (held.has(normalizedLock)) {
    return fn();
  }

  fs.mkdirSync(path.dirname(normalizedLock), { recursive: true });
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const status = tryAcquireLockOnce(normalizedLock);
    if (status === 'acquired') break;
    if (status === 'retry_now') continue;
    if (Date.now() >= deadline) {
      throw new Error('قفل هم‌زمانی فایل آزاد نشد؛ لطفاً مجدداً تلاش کنید.');
    }
    sleepSyncMs(10 + Math.floor(Math.random() * 20));
  }

  held.add(normalizedLock);
  try {
    return fn();
  } finally {
    held.delete(normalizedLock);
    try {
      fs.unlinkSync(normalizedLock);
    } catch {
      // Ignore if already removed
    }
  }
}

/**
 * Asynchronous cross-process advisory lock with re-entrancy guard,
 * bounded timeout, and stale-lock recovery.
 */
export async function withFileLock<T>(
  lockPath: string,
  fn: () => T | Promise<T>,
  timeoutMs = LOCK_TIMEOUT_MS
): Promise<T> {
  const normalizedLock = path.resolve(lockPath);
  const held = getHeldLocks();
  if (held.has(normalizedLock)) {
    return await fn();
  }

  fs.mkdirSync(path.dirname(normalizedLock), { recursive: true });
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const status = tryAcquireLockOnce(normalizedLock);
    if (status === 'acquired') break;
    if (status === 'retry_now') continue;
    if (Date.now() >= deadline) {
      throw new Error('قفل هم‌زمانی پایگاه داده آزاد نشد؛ لطفاً مجدداً تلاش کنید.');
    }
    await sleepAsyncMs(15 + Math.floor(Math.random() * 25));
  }

  held.add(normalizedLock);
  try {
    return await fn();
  } finally {
    held.delete(normalizedLock);
    try {
      fs.unlinkSync(normalizedLock);
    } catch {
      // Ignore if already removed
    }
  }
}

/**
 * Idempotent migration for legacy database records:
 * 1) Resets erroneously granted legacy isFinanceReviewer flags (schemaVersion < 2)
 *    and ensures the initial workspace owner has isSystemAdmin: true.
 * 2) Repairs legacy meetings whose durationSec was stuck at fallback 120s
 *    by re-parsing the real audio file on disk.
 * 3) Recomputes stale BIM mapping unitConflict flags using canonical Persian/SI units.
 */
export function migrateDatabaseState(
  db: DatabaseState,
  uploadsDir = UPLOADS_DIR
): { migrated: boolean } {
  let migrated = false;
  const prevVersion = typeof db.schemaVersion === 'number' ? db.schemaVersion : 1;

  if (prevVersion < CURRENT_SCHEMA_VERSION) {
    if (db.users.length > 0 && !db.users.some((u) => u.isSystemAdmin === true)) {
      db.users[0].isSystemAdmin = true;
    }
    for (const user of db.users) {
      if (user.isFinanceReviewer) {
        user.isFinanceReviewer = false;
      }
    }
    db.schemaVersion = CURRENT_SCHEMA_VERSION;
    migrated = true;
  }

  for (const meeting of db.meetings) {
    if (!meeting.audioFileId) continue;
    const shouldInspectAudio =
      prevVersion < CURRENT_SCHEMA_VERSION || !meeting.durationSec || meeting.durationSec === 120;
    if (!shouldInspectAudio) continue;
    try {
      const resolved = resolveSafeUploadPath(meeting.audioFileId, uploadsDir);
      if (!fs.existsSync(resolved)) continue;
      const stat = fs.statSync(resolved);
      if (!stat.isFile() || stat.size === 0 || stat.size > 30 * 1024 * 1024) continue;
      const buf = fs.readFileSync(resolved);
      const parsedSec = parseAudioDurationSecFromBuffer(
        buf,
        meeting.audioFileName || meeting.audioMimeType || meeting.audioFileId
      );
      if (parsedSec && parsedSec !== meeting.durationSec) {
        meeting.durationSec = parsedSec;
        migrated = true;
      }
    } catch {
      // Never block DB load if an individual audio file is unreadable
    }
  }

  if (db.bimMappings.length > 0 && db.rateCatalogs.length > 0) {
    const rateById = new Map<string, string>();
    for (const catalog of db.rateCatalogs) {
      for (const item of catalog.items) {
        rateById.set(item.id, item.unit);
      }
    }
    for (const mapping of db.bimMappings) {
      const rateUnit = rateById.get(mapping.rateItemId);
      if (!rateUnit) continue;
      const expectedConflict = !areUnitsEquivalent(mapping.modelUnit, rateUnit);
      if (mapping.unitConflict !== expectedConflict) {
        mapping.unitConflict = expectedConflict;
        mapping.confirmed = !expectedConflict;
        migrated = true;
      }
    }
  }

  return { migrated };
}

/**
 * Ensures older persisted db.json files seamlessly upgrade with empty collections if missing.
 * Never re-seeds demo projects or demo users.
 */
function hydrateMissingCollections(
  raw: Partial<DatabaseState>,
  uploadsDir = UPLOADS_DIR
): { state: DatabaseState; migrated: boolean } {
  const base = createCleanProductionDatabase();
  const projects = raw.projects ?? base.projects;
  const bimLibraries = { ...(raw.bimLibraries ?? {}) };
  const bimCoordinateSystems = { ...(raw.bimCoordinateSystems ?? {}) };
  for (const p of projects) {
    if (!bimLibraries[p.id]) bimLibraries[p.id] = createDefaultBimLibrary(p.id);
    if (!bimCoordinateSystems[p.id]) bimCoordinateSystems[p.id] = createDefaultCoordinateSystem(p.id);
  }
  const hydrated: DatabaseState = {
    ...base,
    ...raw,
    teams: [
      ...(raw.teams ?? base.teams),
      ...projects.flatMap((project) => organizationTeams(project.id, raw.teams ?? base.teams)),
    ],
    rubrics: raw.rubrics && raw.rubrics.length > 0 ? raw.rubrics : base.rubrics,
    scoreRevisions: raw.scoreRevisions ?? base.scoreRevisions,
    purchases: raw.purchases ?? base.purchases,
    purchaseInvoices: raw.purchaseInvoices ?? base.purchaseInvoices,
    materialUsages: raw.materialUsages ?? base.materialUsages,
    procurementDiscrepancies: raw.procurementDiscrepancies ?? base.procurementDiscrepancies,
    bimVersions: raw.bimVersions ?? base.bimVersions,
    rateCatalogs: raw.rateCatalogs ?? base.rateCatalogs,
    bimMappings: raw.bimMappings ?? base.bimMappings,
    costEstimates: raw.costEstimates ?? base.costEstimates,
    delayInvestigations: raw.delayInvestigations ?? base.delayInvestigations,
    activityEvents: raw.activityEvents ?? base.activityEvents,
    bimLibraries,
    bimCoordinateSystems,
  };
  const { migrated } = migrateDatabaseState(hydrated, uploadsDir);
  return { state: hydrated, migrated };
}

function getLockPathForDb(dbPath: string): string {
  const resolved = path.resolve(dbPath);
  if (resolved === path.resolve(DB_PATH)) {
    return LOCK_PATH;
  }
  return `${resolved}.lock`;
}

function parseDatabaseFileOrBackup(dbPath: string): Partial<DatabaseState> {
  let raw: string;
  try {
    raw = fs.readFileSync(dbPath, 'utf8');
  } catch (err) {
    throw new Error(
      `خطا در خواندن فایل پایگاه داده؛ عملیات متوقف شد تا اطلاعات فعلی حفظ شود: ${
        err instanceof Error ? err.message : 'unknown'
      }`
    );
  }
  try {
    const parsed = JSON.parse(raw) as Partial<DatabaseState>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('ساختار JSON پایگاه داده نامعتبر است.');
    }
    return parsed;
  } catch (err) {
    try {
      const backupPath = `${dbPath}.corrupt-${Date.now()}.bak`;
      if (!fs.existsSync(backupPath)) {
        fs.copyFileSync(dbPath, backupPath);
      }
    } catch {
      // Best-effort backup; never overwrite original db.json
    }
    throw new Error(
      `فایل پایگاه داده آسیب دیده است و برای جلوگیری از حذف اطلاعات بازنویسی نشد: ${
        err instanceof Error ? err.message : 'parse error'
      }`
    );
  }
}

/**
 * Reads database safely from disk.
 * Coordinates initial creation and schema migration under the exact same cross-process lock
 * used by mutateDatabase, re-reading inside the lock so concurrent writers are never overwritten.
 * Corrupt db.json files are backed up and never overwritten.
 */
export function readDatabaseFromFile(dbPath: string, uploadsDir?: string): DatabaseState {
  const effectiveUploadsDir = uploadsDir ?? path.join(path.dirname(dbPath), 'uploads');
  const lockPath = getLockPathForDb(dbPath);

  if (!fs.existsSync(dbPath)) {
    return withFileLockSync(lockPath, () => {
      if (fs.existsSync(dbPath)) {
        const parsedExisting = parseDatabaseFileOrBackup(dbPath);
        const { state: existingState, migrated } = hydrateMissingCollections(
          parsedExisting,
          effectiveUploadsDir
        );
        if (migrated) {
          writeDatabaseAtomicToPath(existingState, dbPath);
        }
        return existingState;
      }
      const clean = createCleanProductionDatabase();
      clean.schemaVersion = CURRENT_SCHEMA_VERSION;
      writeDatabaseAtomicToPath(clean, dbPath);
      return clean;
    });
  }

  const parsed = parseDatabaseFileOrBackup(dbPath);
  const { state, migrated } = hydrateMissingCollections(parsed, effectiveUploadsDir);
  if (!migrated) {
    return state;
  }

  // Acquire the cross-process lock, re-read the latest committed DB, and apply idempotent migration
  return withFileLockSync(lockPath, () => {
    const freshParsed = parseDatabaseFileOrBackup(dbPath);
    const { state: freshState, migrated: stillMigrated } = hydrateMissingCollections(
      freshParsed,
      effectiveUploadsDir
    );
    if (stillMigrated) {
      writeDatabaseAtomicToPath(freshState, dbPath);
    }
    return freshState;
  });
}

export async function readDatabaseAsync(): Promise<DatabaseState> {
  if (!postgresEnabled()) return readDatabase();
  ensureStorageDirs();
  return hydrateMissingCollections(await readPostgres()).state;
}

export function readDatabase(): DatabaseState {
  if (postgresEnabled()) throw new Error('Use readDatabaseAsync in PostgreSQL mode');
  ensureStorageDirs();
  return readDatabaseFromFile(DB_PATH, UPLOADS_DIR);
}

function writeDatabaseAtomicToPath(state: DatabaseState, dbPath: string): void {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const tmpPath = `${dbPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, dbPath);
}

function writeDatabaseAtomic(state: DatabaseState): void {
  ensureStorageDirs();
  writeDatabaseAtomicToPath(state, DB_PATH);
}

/**
 * Mutates an arbitrary database path atomically under the same cross-process lock
 * used by readDatabaseFromFile (also used by cross-process concurrency tests).
 */
export function mutateDatabaseAtPath<T>(
  dbPath: string,
  fn: (db: DatabaseState) => T | Promise<T>,
  uploadsDir?: string
): Promise<T> {
  const lockPath = getLockPathForDb(dbPath);
  return withFileLock(lockPath, async () => {
    const db = readDatabaseFromFile(dbPath, uploadsDir);
    const result = await fn(db);
    writeDatabaseAtomicToPath(db, dbPath);
    return result;
  });
}

// A snapshot starts when the version was actually seen. Never backdate a current plan.
export function captureSchedule(db: DatabaseState, now = new Date().toISOString()) {
  const history = db.scheduleHistory ??= [];
  for (const project of db.projects) {
    if (history.some(s => s.projectId === project.id && s.version === project.scheduleVersion)) continue;
    history.push({projectId:project.id, version:project.scheduleVersion, capturedAt:now,
      tasks:db.tasks.filter(t => t.projectId === project.id).map(({id,title}) => ({id,title}))});
  }
}

export function mutateDatabase<T>(fn: (db: DatabaseState) => T | Promise<T>): Promise<T> {
  const prev = globalForLocks.__jwDbQueue ?? Promise.resolve();
  const next = prev.then(async () => {
    ensureStorageDirs();
    if (postgresEnabled()) {
      return updatePostgres(async raw => {
        const { state } = hydrateMissingCollections(raw);
        captureSchedule(state);
        const result = await fn(state);
        captureSchedule(state);
        return { state, result };
      });
    }
    return withFileLock(LOCK_PATH, async () => {
      const db = readDatabase();
      captureSchedule(db);
      const result = await fn(db);
      captureSchedule(db);
      writeDatabaseAtomic(db);
      return result;
    });
  });
  globalForLocks.__jwDbQueue = next.catch(() => undefined);
  return next;
}
