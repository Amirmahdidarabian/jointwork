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

export const CURRENT_SCHEMA_VERSION = 2;
const LOCK_STALE_MS = 30_000;
const LOCK_TIMEOUT_MS = 10_000;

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

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Cross-process advisory lock using atomic exclusive file creation ('wx').
 * Prevents concurrent writes across multiple Node.js processes or workers.
 */
export async function withFileLock<T>(
  lockPath: string,
  fn: () => T | Promise<T>,
  timeoutMs = LOCK_TIMEOUT_MS
): Promise<T> {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const deadline = Date.now() + timeoutMs;
  let acquired = false;

  while (!acquired) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        fs.writeSync(fd, `${process.pid}:${Date.now()}\n`);
      } finally {
        fs.closeSync(fd);
      }
      acquired = true;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'EEXIST') throw err;

      // Recover stale lock left behind by a crashed process
      try {
        const st = fs.statSync(lockPath);
        if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch {
        // Lock disappeared between EEXIST and stat — retry immediately
        continue;
      }

      if (Date.now() >= deadline) {
        throw new Error('قفل هم‌زمانی پایگاه داده آزاد نشد؛ لطفاً مجدداً تلاش کنید.');
      }
      await sleepMs(15 + Math.floor(Math.random() * 25));
    }
  }

  try {
    return await fn();
  } finally {
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // Ignore if already removed
    }
  }
}

/**
 * Migrates legacy database records cleanly in place:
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
    // Ensure initial workspace user is flagged as system admin if none exists yet
    if (db.users.length > 0 && !db.users.some((u) => u.isSystemAdmin === true)) {
      db.users[0].isSystemAdmin = true;
    }
    // Revoke legacy auto-granted isFinanceReviewer flags from accounts registered under v1
    for (const user of db.users) {
      if (user.isFinanceReviewer) {
        user.isFinanceReviewer = false;
      }
    }
    db.schemaVersion = CURRENT_SCHEMA_VERSION;
    migrated = true;
  }

  // Repair legacy meetings with stale fallback duration (120s) or missing duration from real audio on disk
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

  // Recompute stale BIM mapping unit conflicts using canonical unit equivalence (e.g., m2 === مترمربع)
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

/**
 * Reads database safely from disk.
 * Only creates a fresh empty database when the file genuinely does not exist (ENOENT).
 * If an existing db.json is corrupt or temporarily unreadable, preserves it (saving a backup copy)
 * and throws instead of silently wiping production data.
 */
export function readDatabaseFromFile(dbPath: string, uploadsDir?: string): DatabaseState {
  const effectiveUploadsDir = uploadsDir ?? path.join(path.dirname(dbPath), 'uploads');
  if (!fs.existsSync(dbPath)) {
    const clean = createCleanProductionDatabase();
    clean.schemaVersion = CURRENT_SCHEMA_VERSION;
    writeDatabaseAtomicToPath(clean, dbPath);
    return clean;
  }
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
    const { state, migrated } = hydrateMissingCollections(parsed, effectiveUploadsDir);
    if (migrated) {
      try {
        writeDatabaseAtomicToPath(state, dbPath);
      } catch {
        // Non-fatal if read-only; migrated in-memory state is still returned
      }
    }
    return state;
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

export function readDatabase(): DatabaseState {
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

// In-process mutex queue + cross-process advisory file lock to serialize concurrent writes atomically
const globalForMutex = globalThis as unknown as { __jwDbQueue?: Promise<unknown> };

export function mutateDatabase<T>(fn: (db: DatabaseState) => T | Promise<T>): Promise<T> {
  const prev = globalForMutex.__jwDbQueue ?? Promise.resolve();
  const next = prev.then(async () => {
    ensureStorageDirs();
    return withFileLock(LOCK_PATH, async () => {
      const db = readDatabase();
      const result = await fn(db);
      writeDatabaseAtomic(db);
      return result;
    });
  });
  globalForMutex.__jwDbQueue = next.catch(() => undefined);
  return next;
}
