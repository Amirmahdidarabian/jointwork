import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseState } from './types';
import { createCleanProductionDatabase } from './seed';
import { createDefaultBimLibrary } from './bimLibrary';
import { createDefaultCoordinateSystem } from './bimCoordinates';

const DATA_DIR = path.resolve(process.cwd(), '.jointwork-data');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

function ensureStorageDirs(): void {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function createUniqueStorageKey(prefix: string, ext = ''): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '_') || 'file';
  const cleanExt = ext.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const uid = crypto.randomUUID();
  return cleanExt ? `${cleanPrefix}_${uid}.${cleanExt}` : `${cleanPrefix}_${uid}`;
}

export function resolveSafeUploadPath(storageKey: string): string {
  ensureStorageDirs();
  const safeName = path.basename(storageKey).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = path.resolve(UPLOADS_DIR, safeName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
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

/**
 * Ensures older persisted db.json files seamlessly upgrade with empty collections if missing.
 * Never re-seeds demo projects or demo users.
 */
function hydrateMissingCollections(raw: Partial<DatabaseState>): DatabaseState {
  const base = createCleanProductionDatabase();
  const projects = raw.projects ?? base.projects;
  const bimLibraries = { ...(raw.bimLibraries ?? {}) };
  const bimCoordinateSystems = { ...(raw.bimCoordinateSystems ?? {}) };
  for (const p of projects) {
    if (!bimLibraries[p.id]) bimLibraries[p.id] = createDefaultBimLibrary(p.id);
    if (!bimCoordinateSystems[p.id]) bimCoordinateSystems[p.id] = createDefaultCoordinateSystem(p.id);
  }
  return {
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
}

/**
 * Reads database safely from disk.
 * Only creates a fresh empty database when the file genuinely does not exist (ENOENT).
 * If an existing db.json is corrupt or temporarily unreadable, preserves it (saving a backup copy)
 * and throws instead of silently wiping production data.
 */
export function readDatabaseFromFile(dbPath: string): DatabaseState {
  if (!fs.existsSync(dbPath)) {
    const clean = createCleanProductionDatabase();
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
    return hydrateMissingCollections(parsed);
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
  return readDatabaseFromFile(DB_PATH);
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

// Mutex queue to serialize concurrent writes atomically
const globalForMutex = globalThis as unknown as { __jwDbQueue?: Promise<unknown> };

export function mutateDatabase<T>(fn: (db: DatabaseState) => T | Promise<T>): Promise<T> {
  const prev = globalForMutex.__jwDbQueue ?? Promise.resolve();
  const next = prev.then(async () => {
    const db = readDatabase();
    const result = await fn(db);
    writeDatabaseAtomic(db);
    return result;
  });
  globalForMutex.__jwDbQueue = next.catch(() => undefined);
  return next;
}
