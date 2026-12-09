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
  fs.writeFileSync(resolved, buffer);
  return safeName;
}

export function readUploadedBuffer(storageKey: string): Buffer | null {
  ensureStorageDirs();
  const resolved = resolveSafeUploadPath(storageKey);
  if (!fs.existsSync(resolved)) return null;
  return fs.readFileSync(resolved);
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

export function readDatabase(): DatabaseState {
  ensureStorageDirs();
  if (!fs.existsSync(DB_PATH)) {
    const clean = createCleanProductionDatabase();
    writeDatabaseAtomic(clean);
    return clean;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseState>;
    return hydrateMissingCollections(parsed);
  } catch {
    const clean = createCleanProductionDatabase();
    writeDatabaseAtomic(clean);
    return clean;
  }
}

function writeDatabaseAtomic(state: DatabaseState): void {
  ensureStorageDirs();
  const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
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
