import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseState } from './types';
import { createSeedDatabase } from './seed';
import { createDefaultBimLibrary } from './bimLibrary';
import { createDefaultCoordinateSystem } from './bimCoordinates';

const DATA_DIR = path.resolve(process.cwd(), '.jointwork-data');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

function ensureStorageDirs(): void {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function createSilentWavBuffer(durationSec = 2): Buffer {
  const sampleRate = 8000;
  const numSamples = sampleRate * durationSec;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * 330 * i) / sampleRate) * 1400);
    buffer.writeInt16LE(val, 44 + i * 2);
  }
  return buffer;
}

function createMinimalPdfBuffer(title: string): Buffer {
  const safeText = title.replace(/[()\\]/g, '');
  const content = `%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>endobj\n4 0 obj<< /Length ${safeText.length + 44} >>stream\nBT /F1 14 Tf 60 760 Td (Jointwork Document: ${safeText}) Tj ET\nendstream\nendobj\nxref\n0 5\n0000000000 65535 f \ntrailer<< /Size 5 /Root 1 0 R >>\nstartxref\n0\n%%EOF\n`;
  return Buffer.from(content, 'utf8');
}

function createSampleIfcBuffer(version: number): Buffer {
  const corridorLen = version >= 3 ? '5.0' : '4.0';
  const entryX = version >= 3 ? '-2.0' : '-3.0';
  const openingLine =
    version >= 3
      ? `#303=IFCOPENINGELEMENT('1B9Wq$x8M4Tn6CZkt2JVu8',$,'بازشو',$,$,$,$,$);\n`
      : '';
  const ifc = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('Jointwork Sample BIM v${version}'),'2;1');\nFILE_NAME('aftab_v${version}.ifc','2026-12-05T08:00:00',('Jointwork'),('Jointwork'),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#201=IFCWALL('2O2Fr$t4X7Zf8NOew3FNr2',$,'دیوار راهرو','L=${corridorLen}m H=3.0m',$,$,$,$);\n#202=IFCWALL('3K8Lm$p2Q9Xr4PVdw7GHy5',$,'دیوار ورودی','X=${entryX}m L=4.0m H=3.0m',$,$,$,$);\n${openingLine}#204=IFCSLAB('5P4Rt$k1W6Yb9MNzx8AQc3',$,'دال کف طبقه دوم',$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n`;
  return Buffer.from(ifc, 'utf8');
}

function ensureSeedAssets(): void {
  ensureStorageDirs();
  const assets: Array<{ key: string; make: () => Buffer }> = [
    { key: 'aud_sample_1.wav', make: () => createSilentWavBuffer(3) },
    { key: 'aud_sample_voice_1.wav', make: () => createSilentWavBuffer(2) },
    { key: 'seed_plan_v1.pdf', make: () => createMinimalPdfBuffer('East Facade Plan v1') },
    { key: 'seed_plan_v2.pdf', make: () => createMinimalPdfBuffer('East Facade Plan v2') },
    { key: 'seed_invoice_1024.pdf', make: () => createMinimalPdfBuffer('Invoice 1024 - Cement 100 bags') },
    { key: 'seed_pardis_secret.pdf', make: () => createMinimalPdfBuffer('Pardis Confidential Estimate') },
    { key: 'seed_aftab_v1.ifc', make: () => createSampleIfcBuffer(1) },
    { key: 'seed_aftab_v2.ifc', make: () => createSampleIfcBuffer(2) },
    { key: 'seed_aftab_v3.ifc', make: () => createSampleIfcBuffer(3) },
  ];
  for (const a of assets) {
    const dest = path.join(UPLOADS_DIR, a.key);
    if (!fs.existsSync(dest)) {
      fs.writeFileSync(dest, a.make());
    }
  }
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
  ensureSeedAssets();
  const resolved = resolveSafeUploadPath(storageKey);
  if (!fs.existsSync(resolved)) return null;
  return fs.readFileSync(resolved);
}

/**
 * Ensures older persisted db.json files seamlessly upgrade with new collections if missing.
 */
function hydrateMissingCollections(raw: Partial<DatabaseState>): DatabaseState {
  const seed = createSeedDatabase();
  const projects = raw.projects ?? seed.projects;
  const bimLibraries = { ...(raw.bimLibraries ?? {}) };
  const bimCoordinateSystems = { ...(raw.bimCoordinateSystems ?? {}) };
  for (const p of projects) {
    if (!bimLibraries[p.id]) bimLibraries[p.id] = createDefaultBimLibrary(p.id);
    if (!bimCoordinateSystems[p.id]) bimCoordinateSystems[p.id] = createDefaultCoordinateSystem(p.id);
  }
  return {
    ...seed,
    ...raw,
    scoreRevisions: raw.scoreRevisions ?? seed.scoreRevisions,
    purchases: raw.purchases ?? seed.purchases,
    purchaseInvoices: raw.purchaseInvoices ?? seed.purchaseInvoices,
    materialUsages: raw.materialUsages ?? seed.materialUsages,
    procurementDiscrepancies: raw.procurementDiscrepancies ?? seed.procurementDiscrepancies,
    bimVersions: raw.bimVersions ?? seed.bimVersions,
    rateCatalogs: raw.rateCatalogs ?? seed.rateCatalogs,
    bimMappings: raw.bimMappings ?? seed.bimMappings,
    costEstimates: raw.costEstimates ?? seed.costEstimates,
    delayInvestigations: raw.delayInvestigations ?? seed.delayInvestigations,
    activityEvents: raw.activityEvents ?? seed.activityEvents,
    bimLibraries,
    bimCoordinateSystems,
  };
}

export function readDatabase(): DatabaseState {
  ensureSeedAssets();
  if (!fs.existsSync(DB_PATH)) {
    const seeded = createSeedDatabase();
    writeDatabaseAtomic(seeded);
    return seeded;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseState>;
    return hydrateMissingCollections(parsed);
  } catch {
    const seeded = createSeedDatabase();
    writeDatabaseAtomic(seeded);
    return seeded;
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
