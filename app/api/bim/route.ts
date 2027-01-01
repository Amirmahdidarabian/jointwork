import { readDatabaseAsync } from '@/lib/db';
import fs from 'node:fs';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireProjectAccess } from '@/lib/auth';
import { readXlsxFirstSheetRows } from '@/lib/xlsxReader';
import {
  createUniqueStorageKey,
  deleteUploadedBuffer,
  mutateDatabase,
  promoteTempUploadToStorage,
} from '@/lib/db';
import { MultipartUploadError, parseMultipartStream } from '@/lib/multipartStream';
import {
  calculateStageAwareCostEstimate,
  compareBimVersions,
  computeElementTakeoffValue,
  getDefaultBimSheets,
  parseBimSourceFile,
} from '@/lib/bim';
import {
  detectSheetSourceByFileName,
  parseCsvMatrix,
  parseSheetsManifestJson,
} from '@/lib/ifcSemantics';
import { areUnitsEquivalent } from '@/lib/units';
import {
  buildSanitizedFavorite,
  canDeleteElementType,
  createDefaultBimLibrary,
  isLayerLockedForElement,
  publishTypeAndSyncInstances,
  type BimElementType,
  type BimLibraryCategory,
  type BimSavedView,
} from '@/lib/bimLibrary';
import {
  createDefaultCoordinateSystem,
  solveTwoPointSurveyAlignment,
  type Vec3,
} from '@/lib/bimCoordinates';
import type {
  BimDrawingSheet,
  BimElementQuantity,
  BimExtractedSchedule,
  BimImportValidationReport,
  BimModelVersion,
  BimStoryLevel,
  ChangeCostEstimate,
  ConstructionStage,
  DisciplineKey,
  ProjectFile,
  ScheduleOfRatesCatalog,
  ScheduleOfRatesItem,
} from '@/lib/types';

function sanitizeIfcQuantities(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, number> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 40) break;
    const key = String(k).trim().slice(0, 64);
    const num = Number(v);
    if (key && Number.isFinite(num)) {
      out[key] = Math.round(num * 1000) / 1000;
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

function sanitizeIfcPropertySets(
  raw: unknown
): Record<string, Record<string, string | number | boolean>> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, Record<string, string | number | boolean>> = {};
  let setCount = 0;
  for (const [setNameRaw, propsRaw] of Object.entries(raw as Record<string, unknown>)) {
    if (setCount >= 24) break;
    if (!propsRaw || typeof propsRaw !== 'object' || Array.isArray(propsRaw)) continue;
    const setName = String(setNameRaw).trim().slice(0, 80);
    if (!setName) continue;
    const cleanProps: Record<string, string | number | boolean> = {};
    let propCount = 0;
    for (const [pkRaw, pv] of Object.entries(propsRaw as Record<string, unknown>)) {
      if (propCount >= 40) break;
      const pk = String(pkRaw).trim().slice(0, 64);
      if (!pk) continue;
      if (typeof pv === 'boolean') {
        cleanProps[pk] = pv;
        propCount += 1;
      } else if (typeof pv === 'number' && Number.isFinite(pv)) {
        cleanProps[pk] = Math.round(pv * 1000) / 1000;
        propCount += 1;
      } else if (typeof pv === 'string') {
        const trimmed = pv.trim().slice(0, 200);
        if (trimmed) {
          cleanProps[pk] = trimmed;
          propCount += 1;
        }
      }
    }
    if (propCount > 0) {
      out[setName] = cleanProps;
      setCount += 1;
    }
  }
  return setCount > 0 ? out : undefined;
}

function sanitizeClientSchedules(raw: unknown): BimExtractedSchedule[] {
  if (!Array.isArray(raw)) return [];
  const out: BimExtractedSchedule[] = [];
  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = String(obj.name || '').trim().slice(0, 120);
    if (!name) continue;
    const columns = Array.isArray(obj.columns)
      ? obj.columns.map((c) => String(c).trim().slice(0, 64)).filter(Boolean).slice(0, 40)
      : [];
    const rowsRaw = Array.isArray(obj.rows) ? obj.rows.slice(0, 500) : [];
    const rows = rowsRaw
      .map((r) => {
        if (!r || typeof r !== 'object') return null;
        const robj = r as Record<string, unknown>;
        const valsRaw = (robj.values && typeof robj.values === 'object' ? robj.values : {}) as Record<string, unknown>;
        const values: Record<string, string | number | boolean> = {};
        for (const [k, v] of Object.entries(valsRaw).slice(0, 40)) {
          const kk = String(k).trim().slice(0, 64);
          if (!kk) continue;
          if (typeof v === 'boolean') values[kk] = v;
          else if (typeof v === 'number' && Number.isFinite(v)) values[kk] = Math.round(v * 1000) / 1000;
          else if (v !== null && v !== undefined) values[kk] = String(v).trim().slice(0, 200);
        }
        return {
          globalId: robj.globalId ? String(robj.globalId).slice(0, 64) : undefined,
          elementName: robj.elementName ? String(robj.elementName).slice(0, 120) : undefined,
          values,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    if (columns.length > 0 && rows.length > 0) {
      out.push({
        id: String(obj.id || `sch_${Date.now()}_${out.length}`).slice(0, 64),
        name,
        source: obj.source === 'csv_xlsx' ? 'csv_xlsx' : 'ifc_pset',
        sourceFileName: obj.sourceFileName ? String(obj.sourceFileName).slice(0, 160) : undefined,
        sourceFileId: obj.sourceFileId ? String(obj.sourceFileId).slice(0, 64) : undefined,
        sourceFileVersion: Number.isFinite(Number(obj.sourceFileVersion)) ? Number(obj.sourceFileVersion) : undefined,
        columns,
        rows,
        importedAt: obj.importedAt ? String(obj.importedAt).slice(0, 40) : undefined,
      });
    }
  }
  return out;
}

function parseGenericScheduleMatrix(fileName: string, buffer: Buffer): {
  columns: string[];
  rows: BimExtractedSchedule['rows'];
  warnings: string[];
} {
  const lower = fileName.toLowerCase();
  const warnings: string[] = [];
  let matrix: string[][] = [];

  if (lower.endsWith('.csv')) {
    matrix = parseCsvMatrix(buffer.toString('utf8'));
  } else {
    const sheetRows = readXlsxFirstSheetRows(buffer);
    matrix = sheetRows.map((r) => r.cells.map((c) => String(c || '').trim()));
  }

  // Skip leading Revit title banner rows (single-cell rows before the multi-column header)
  let headerIdx = matrix.findIndex((r) => r.filter((c) => c.trim().length > 0).length >= 2);
  if (headerIdx < 0) headerIdx = 0;
  const rawHeader = matrix[headerIdx] || [];
  const columns = rawHeader
    .map((h, i) => (h.trim() || `ستون ${i + 1}`).slice(0, 64))
    .slice(0, 40);

  if (columns.length === 0) {
    return { columns: [], rows: [], warnings: ['سرستون معتبری در فایل جدول یافت نشد.'] };
  }

  const gidColIdx = columns.findIndex((c) => /globalid|guid|ifcguid/i.test(c));
  const nameColIdx = columns.findIndex((c) => /^(name|family|type|mark|نام|شرح)/i.test(c));

  const rows: BimExtractedSchedule['rows'] = [];
  for (let i = headerIdx + 1; i < matrix.length && rows.length < 500; i++) {
    const cells = matrix[i];
    if (!cells.some((c) => c.trim().length > 0)) continue;
    const values: Record<string, string | number | boolean> = {};
    columns.forEach((col, cIdx) => {
      const raw = String(cells[cIdx] ?? '').trim().slice(0, 200);
      if (raw === '') return;
      const numericClean = raw.replace(/,/g, '');
      const num = Number(numericClean);
      values[col] = numericClean !== '' && Number.isFinite(num) ? Math.round(num * 1000) / 1000 : raw;
    });
    if (Object.keys(values).length === 0) continue;
    rows.push({
      globalId: gidColIdx >= 0 && cells[gidColIdx] ? String(cells[gidColIdx]).slice(0, 64) : undefined,
      elementName: nameColIdx >= 0 && cells[nameColIdx] ? String(cells[nameColIdx]).slice(0, 120) : undefined,
      values,
    });
  }
  if (matrix.length - (headerIdx + 1) > 500) {
    warnings.push('برای حفظ سرعت نمایش، ۵۰۰ ردیف اول جدول بارگذاری شد.');
  }
  return { columns, rows, warnings };
}

const SHEET_EXT_MIME: Record<string, { fileType: ProjectFile['fileType']; mime: string }> = {
  pdf: { fileType: 'PDF', mime: 'application/pdf' },
  dwg: { fileType: 'DWG', mime: 'application/acad' },
  dxf: { fileType: 'DWG', mime: 'application/dxf' },
  png: { fileType: 'IMAGE', mime: 'image/png' },
  jpg: { fileType: 'IMAGE', mime: 'image/jpeg' },
  jpeg: { fileType: 'IMAGE', mime: 'image/jpeg' },
  webp: { fileType: 'IMAGE', mime: 'image/webp' },
  svg: { fileType: 'IMAGE', mime: 'image/svg+xml' },
};

function normalizeScope(raw: string): ScheduleOfRatesItem['scope'] {
  const s = raw.trim();
  if (s.includes('تخریب') || s.toLowerCase().includes('demo')) return 'demolition';
  if (s.includes('ترمیم') || s.includes('بازسازی') || s.toLowerCase().includes('reinstate'))
    return 'reinstatement';
  if (s.includes('مصالح') || s.includes('تهیه') || s.toLowerCase().includes('material'))
    return 'material_only';
  return 'installed_work';
}

async function parseCatalogFile(
  fileName: string,
  buffer: Buffer
): Promise<{
  items: ScheduleOfRatesItem[];
  totalRows: number;
  warnings: string[];
}> {
  const warnings: string[] = [];
  const items: ScheduleOfRatesItem[] = [];
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.csv')) {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const totalRows = Math.max(0, lines.length - 1);
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const [code, description, unit, rateStr, scopeRaw, discipline] = cols;
      const rateNum = Number(String(rateStr || '').replace(/[^0-9.-]/g, ''));
      if (!code || !description || !unit || !Number.isFinite(rateNum) || rateNum <= 0) {
        warnings.push(`ردیف ${i + 1}: کد، شرح، واحد یا نرخ معتبر نیست و نادیده گرفته شد.`);
        continue;
      }
      items.push({
        id: `sri_${Date.now()}_${i}`,
        code,
        description,
        unit,
        rateRial: Math.round(rateNum),
        scope: normalizeScope(scopeRaw || 'installed_work'),
        discipline: discipline || 'معماری',
      });
    }
    return { items, totalRows, warnings };
  }

  // Zero-dependency XLSX parsing with strict decompression size guard
  const sheetRows = readXlsxFirstSheetRows(buffer);
  if (sheetRows.length === 0) {
    return { items: [], totalRows: 0, warnings: ['کاربرگ معتبری در فایل اکسل یافت نشد.'] };
  }

  let totalRows = 0;
  for (const row of sheetRows) {
    if (row.rowNumber === 1) continue; // Header row
    totalRows += 1;
    const code = String(row.cells[0] || '').trim();
    const description = String(row.cells[1] || '').trim();
    const unit = String(row.cells[2] || '').trim();
    const rateRaw = String(row.cells[3] || '').replace(/[^0-9.-]/g, '');
    const scopeRaw = String(row.cells[4] || 'installed_work');
    const discipline = String(row.cells[5] || 'معماری').trim();
    const rateNum = Number(rateRaw);

    if (!code || !description || !unit || !Number.isFinite(rateNum) || rateNum <= 0) {
      warnings.push(`ردیف ${row.rowNumber}: مقادیر کد، شرح، واحد یا نرخ (ریال) ناقص است.`);
      continue;
    }
    items.push({
      id: `sri_${Date.now()}_${row.rowNumber}`,
      code,
      description,
      unit,
      rateRial: Math.round(rateNum),
      scope: normalizeScope(scopeRaw),
      discipline: discipline || 'معماری',
    });
  }

  return { items, totalRows, warnings };
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get('content-type') || '';

  // Multipart: upload IFC model OR import XLSX/CSV Schedule of Rates
  if (contentType.includes('multipart/form-data')) {
    const auth = requireAuth(req, await readDatabaseAsync());
    if ('errorStatus' in auth) {
      return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
    }
    const maxBimMb = Math.max(20, Math.min(500, Number(process.env.MAX_BIM_UPLOAD_MB) || 120));
    const maxBimBytes = maxBimMb * 1024 * 1024;
    const maxCatalogBytes = 50 * 1024 * 1024;

    let parsedUpload: Awaited<ReturnType<typeof parseMultipartStream>>;
    try {
      parsedUpload = await parseMultipartStream(req, {
        maxFileBytes: maxBimBytes,
        maxFieldBytes: 20 * 1024 * 1024, // allow rich clientElements + schedules JSON up to 20 MB
        computeSha256: true,
        limitExceededMessage: `حجم فایل مدل BIM نباید بیشتر از ${maxBimMb} مگابایت باشد.`,
        maxFileBytesForPart: ({ fileName, fieldsSoFar }) => {
          const lower = fileName.toLowerCase();
          if (
            fieldsSoFar.action === 'import_catalog' ||
            fieldsSoFar.action === 'import_bim_schedule' ||
            fieldsSoFar.action === 'attach_bim_sheet' ||
            lower.endsWith('.xlsx') ||
            lower.endsWith('.csv') ||
            lower.endsWith('.pdf') ||
            lower.endsWith('.dwg') ||
            lower.endsWith('.dxf')
          ) {
            return {
              maxBytes: maxCatalogBytes,
              errorMessage: 'حجم فایل اکسل/PDF/DWG/شیت پیوست نباید بیشتر از ۵۰ مگابایت باشد.',
            };
          }
          return {
            maxBytes: maxBimBytes,
            errorMessage: `حجم فایل مدل BIM نباید بیشتر از ${maxBimMb} مگابایت باشد.`,
          };
        },
      });
    } catch (err) {
      if (err instanceof MultipartUploadError) {
        return NextResponse.json({ error: err.message }, { status: err.httpStatus });
      }
      return NextResponse.json({ error: 'خطا در دریافت فایل بارگذاری‌شده.' }, { status: 400 });
    }

    let promotedKey: string | null = null;
    try {
      const action = String(parsedUpload.fields.action || 'upload_ifc');
      const projectId = String(parsedUpload.fields.projectId || '');
      const file = parsedUpload.getFile('file') || parsedUpload.getFile();

      if (!projectId || !file) {
        return NextResponse.json({ error: 'پروژه و فایل بارگذاری الزامی است.' }, { status: 400 });
      }

      const access = requireProjectAccess(req, projectId, 'manage_bim', auth.db);
      if ('errorStatus' in access) {
        return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
      }

      if (action === 'import_catalog' && file.sizeBytes > maxCatalogBytes) {
        return NextResponse.json(
          { error: 'حجم فایل اکسل فهرست‌بها نباید بیشتر از ۵۰ مگابایت باشد.' },
          { status: 413 }
        );
      }
      if (file.sizeBytes > maxBimBytes) {
        return NextResponse.json(
          { error: `حجم فایل مدل BIM نباید بیشتر از ${maxBimMb} مگابایت باشد.` },
          { status: 413 }
        );
      }

      const now = new Date().toISOString();

      if (action === 'import_catalog') {
        const lower = file.fileName.toLowerCase();
        if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv')) {
          return NextResponse.json(
            { error: 'برای بارگذاری فهرست‌بها فقط فایل‌های XLSX یا CSV پشتیبانی می‌شوند.' },
            { status: 400 }
          );
        }

        const title = String(parsedUpload.fields.title || '').trim() || `فهرست‌بها (${file.fileName})`;
        const yearVersion = String(parsedUpload.fields.yearVersion || '۱۴۰۵').trim();
        const discipline = String(parsedUpload.fields.discipline || 'ابنیه و معماری').trim();

        let parsed: Awaited<ReturnType<typeof parseCatalogFile>>;
        try {
          // Read bounded catalog file from disk temp file (<= 50 MB)
          const catalogBuf = fs.readFileSync(file.tempPath);
          parsed = await parseCatalogFile(file.fileName, catalogBuf);
        } catch {
          return NextResponse.json(
            { error: 'خواندن فایل اکسل/CSV با خطا مواجه شد. لطفاً از ساختار ستون‌های استاندارد (کد، شرح، واحد، نرخ ریال) اطمینان حاصل کنید.' },
            { status: 400 }
          );
        }

        if (parsed.items.length === 0) {
          return NextResponse.json(
            {
              error:
                'هیچ ردیف معتبری از فایل فهرست‌بها استخراج نشد. ترتیب ستون‌ها باید: کد، شرح، واحد، نرخ (ریال)، نوع عملیات، رشته باشد.',
              warnings: parsed.warnings,
            },
            { status: 400 }
          );
        }

        const ext = lower.endsWith('.csv') ? 'csv' : 'xlsx';
        const storageKey = promoteTempUploadToStorage(file.tempPath, createUniqueStorageKey('cat', ext));
        promotedKey = storageKey;

        const catalog = await mutateDatabase((db) => {
          const bimFolder =
            db.folders.find((f) => f.projectId === projectId && f.name.includes('BIM')) ||
            db.folders.find((f) => f.projectId === projectId);
          const fileId = `fil_${Date.now()}_cat`;
          db.files.unshift({
            id: fileId,
            projectId,
            folderId: bimFolder?.id || '',
            name: file.fileName,
            fileType: 'XLSX',
            currentVersion: 1,
            updatedAt: now,
            versions: [
              {
                version: 1,
                fileName: file.fileName,
                sizeBytes: file.sizeBytes,
                mimeType: file.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                storageKey,
                uploadedBy: access.user.id,
                uploadedAt: now,
                note: `ورود فایل فهرست‌بها ${yearVersion}`,
              },
            ],
          });

          const rec: ScheduleOfRatesCatalog = {
            id: `cat_${Date.now()}`,
            projectId,
            title,
            yearVersion,
            discipline,
            currency: 'IRR',
            sourceFileId: fileId,
            sourceFileName: file.fileName,
            status: 'pending_confirmation',
            isSampleData: false,
            validationSummary: {
              totalRows: parsed.totalRows,
              validRows: parsed.items.length,
              warnings: parsed.warnings,
            },
            items: parsed.items,
            createdAt: now,
          };
          db.rateCatalogs.unshift(rec);

          db.auditEvents.unshift({
            id: `aud_${Date.now()}_cat`,
            projectId,
            actorId: access.user.id,
            actorLabel: access.user.fullName,
            eventType: 'bim_updated',
            title: 'بارگذاری فایل فهرست‌بها (در انتظار تأیید)',
            referenceLabel: `${rec.title} (${rec.items.length} ردیف معتبر)`,
            createdAt: now,
          });
          return rec;
        });

        promotedKey = null;
        return NextResponse.json({ catalog }, { status: 201 });
      }

      // Action: attach_bim_sheet (PDF / DWG / DXF / PNG / JPG / WEBP / SVG linked to a BIM model version)
      if (action === 'attach_bim_sheet') {
        const versionId = String(parsedUpload.fields.versionId || '').trim();
        const lower = file.fileName.toLowerCase();
        const ext = lower.split('.').pop()?.replace(/[^a-z0-9]/g, '') || '';
        const meta = SHEET_EXT_MIME[ext];
        if (!meta) {
          return NextResponse.json(
            {
              error:
                'فرمت فایل شیت پشتیبانی نمی‌شود. فایل‌های PDF، DWG، DXF یا تصویر (PNG/JPG/WEBP/SVG) مجاز هستند.',
            },
            { status: 400 }
          );
        }
        if (file.sizeBytes > maxCatalogBytes) {
          return NextResponse.json(
            { error: 'حجم فایل شیت نباید بیشتر از ۵۰ مگابایت باشد.' },
            { status: 413 }
          );
        }

        const rawCode = String(parsedUpload.fields.code || '').trim();
        const rawTitle = String(parsedUpload.fields.title || '').trim();
        const baseNoExt = file.fileName.replace(/\.[^.]+$/, '');
        const codeMatch = baseNoExt.match(/^([A-Za-z]{1,4}[-.\s]?\d{2,4}[A-Za-z]?)/);
        const sheetCode = (rawCode || codeMatch?.[1] || `SH-${String(Date.now()).slice(-3)}`).slice(0, 32);
        const sheetTitle = (rawTitle || baseNoExt).slice(0, 140);
        const discipline = String(parsedUpload.fields.discipline || 'Architecture').trim().slice(0, 60);
        const scale = String(parsedUpload.fields.scale || '—').trim().slice(0, 32);
        const linkedView = String(parsedUpload.fields.linkedView || '').trim().slice(0, 80) || undefined;
        const notes = String(parsedUpload.fields.notes || '').trim().slice(0, 200) || undefined;

        const storageKey = promoteTempUploadToStorage(file.tempPath, createUniqueStorageKey('sht', ext));
        promotedKey = storageKey;

        const result = await mutateDatabase((db) => {
          const targetVer =
            db.bimVersions.find((v) => v.projectId === projectId && v.id === versionId) ||
            db.bimVersions.find((v) => v.projectId === projectId);
          if (!targetVer) return null;

          const bimFolder =
            db.folders.find((f) => f.projectId === projectId && f.name.includes('BIM')) ||
            db.folders.find((f) => f.projectId === projectId);

          const fileId = `fil_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_sht`;
          db.files.unshift({
            id: fileId,
            projectId,
            folderId: bimFolder?.id || '',
            name: file.fileName,
            fileType: meta.fileType,
            currentVersion: 1,
            updatedAt: now,
            versions: [
              {
                version: 1,
                fileName: file.fileName,
                sizeBytes: file.sizeBytes,
                mimeType: meta.mime,
                storageKey,
                uploadedBy: access.user.id,
                uploadedAt: now,
                note: `شیت پیوست مدل ${targetVer.modelName} (${sheetCode})`,
              },
            ],
          });

          const sheet: BimDrawingSheet = {
            id: `sht_att_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            code: sheetCode,
            title: sheetTitle,
            scale,
            discipline,
            kind: 'attached',
            source: detectSheetSourceByFileName(file.fileName),
            fileId,
            fileVersion: 1,
            fileName: file.fileName,
            mimeType: meta.mime,
            linkedView,
            notes,
            uploadedAt: now,
          };
          if (!targetVer.sheets) targetVer.sheets = getDefaultBimSheets(targetVer.modelName);
          // Place newly attached real sheet at the front (replace existing attached entry with same code+file)
          const existingIdx = targetVer.sheets.findIndex(
            (s) => s.kind === 'attached' && s.code.toLowerCase() === sheetCode.toLowerCase() && s.fileName === file.fileName
          );
          if (existingIdx >= 0) targetVer.sheets[existingIdx] = sheet;
          else targetVer.sheets.unshift(sheet);

          db.auditEvents.unshift({
            id: `aud_${Date.now()}_sht`,
            projectId,
            actorId: access.user.id,
            actorLabel: access.user.fullName,
            eventType: 'bim_updated',
            title: 'پیوست شیت نقشه اجرایی به مدل BIM',
            referenceLabel: `${sheetCode} — ${file.fileName} (${targetVer.modelName})`,
            createdAt: now,
          });
          return { sheet, bimVersion: targetVer };
        });

        if (!result) {
          deleteUploadedBuffer(storageKey);
          promotedKey = null;
          return NextResponse.json(
            { error: 'نسخه مدل BIM مقصد برای پیوست شیت یافت نشد.' },
            { status: 404 }
          );
        }
        promotedKey = null;
        return NextResponse.json(result, { status: 201 });
      }

      // Action: import_bim_schedule (Revit Export schedules to Excel/CSV)
      if (action === 'import_bim_schedule') {
        const versionId = String(parsedUpload.fields.versionId || '').trim();
        const lower = file.fileName.toLowerCase();
        if (!lower.endsWith('.csv') && !lower.endsWith('.xlsx')) {
          return NextResponse.json(
            { error: 'برای ورود جدول رویت فقط فایل‌های CSV یا XLSX پشتیبانی می‌شوند.' },
            { status: 400 }
          );
        }
        if (file.sizeBytes > maxCatalogBytes) {
          return NextResponse.json(
            { error: 'حجم فایل جدول نباید بیشتر از ۵۰ مگابایت باشد.' },
            { status: 413 }
          );
        }

        let parsedSched: ReturnType<typeof parseGenericScheduleMatrix>;
        try {
          const schedBuf = fs.readFileSync(file.tempPath);
          parsedSched = parseGenericScheduleMatrix(file.fileName, schedBuf);
        } catch {
          return NextResponse.json(
            { error: 'خواندن فایل جدول CSV/XLSX با خطا مواجه شد.' },
            { status: 400 }
          );
        }
        if (parsedSched.columns.length === 0 || parsedSched.rows.length === 0) {
          return NextResponse.json(
            {
              error: 'هیچ ردیف معتبری از فایل جدول استخراج نشد.',
              warnings: parsedSched.warnings,
            },
            { status: 400 }
          );
        }

        const ext = lower.endsWith('.csv') ? 'csv' : 'xlsx';
        const storageKey = promoteTempUploadToStorage(file.tempPath, createUniqueStorageKey('sch', ext));
        promotedKey = storageKey;
        const scheduleName = String(
          parsedUpload.fields.scheduleName || file.fileName.replace(/\.[^.]+$/, '')
        )
          .trim()
          .slice(0, 120);

        const result = await mutateDatabase((db) => {
          const targetVer =
            db.bimVersions.find((v) => v.projectId === projectId && v.id === versionId) ||
            db.bimVersions.find((v) => v.projectId === projectId);
          if (!targetVer) return null;

          const bimFolder =
            db.folders.find((f) => f.projectId === projectId && f.name.includes('BIM')) ||
            db.folders.find((f) => f.projectId === projectId);

          const fileId = `fil_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_sch`;
          db.files.unshift({
            id: fileId,
            projectId,
            folderId: bimFolder?.id || '',
            name: file.fileName,
            fileType: 'XLSX',
            currentVersion: 1,
            updatedAt: now,
            versions: [
              {
                version: 1,
                fileName: file.fileName,
                sizeBytes: file.sizeBytes,
                mimeType:
                  ext === 'csv'
                    ? 'text/csv; charset=utf-8'
                    : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                storageKey,
                uploadedBy: access.user.id,
                uploadedAt: now,
                note: `جدول رویت پیوست مدل ${targetVer.modelName}`,
              },
            ],
          });

          const schedule: BimExtractedSchedule = {
            id: `sch_file_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            name: scheduleName,
            source: 'csv_xlsx',
            sourceFileName: file.fileName,
            sourceFileId: fileId,
            sourceFileVersion: 1,
            columns: parsedSched.columns,
            rows: parsedSched.rows,
            importedAt: now,
          };
          if (!targetVer.schedules) targetVer.schedules = [];
          targetVer.schedules.unshift(schedule);

          db.auditEvents.unshift({
            id: `aud_${Date.now()}_sch`,
            projectId,
            actorId: access.user.id,
            actorLabel: access.user.fullName,
            eventType: 'bim_updated',
            title: 'ورود جدول متره/رویت (CSV/XLSX) به مدل BIM',
            referenceLabel: `${scheduleName} (${parsedSched.rows.length} ردیف)`,
            createdAt: now,
          });

          return { schedule, warnings: parsedSched.warnings, bimVersion: targetVer };
        });

        if (!result) {
          deleteUploadedBuffer(storageKey);
          promotedKey = null;
          return NextResponse.json(
            { error: 'نسخه مدل BIM مقصد برای ورود جدول یافت نشد.' },
            { status: 404 }
          );
        }
        promotedKey = null;
        return NextResponse.json(result, { status: 201 });
      }

      // Action: upload_ifc / upload_bim (honest validation: accepts IFC; native RVT/PLN rejected with export guidance)
      const lowerName = file.fileName.toLowerCase();
      const isNativeUnsupported =
        lowerName.endsWith('.rvt') ||
        lowerName.endsWith('.rfa') ||
        lowerName.endsWith('.pln') ||
        lowerName.endsWith('.pla') ||
        lowerName.endsWith('.bpn') ||
        lowerName.endsWith('.bimx');

      const fullSha256 = file.sha256 || '';

      if (!lowerName.endsWith('.ifc') && !isNativeUnsupported) {
        return NextResponse.json(
          {
            error:
              'فرمت فایل پشتیبانی نمی‌شود. برای ورود دقیق و قابل ممیزی مدل، فایل استاندارد IFC (.ifc) بارگذاری کنید.',
          },
          { status: 400 }
        );
      }

      const modelName = String(parsedUpload.fields.modelName || 'مدل معماری').trim().slice(0, 120);
      const discipline = String(parsedUpload.fields.discipline || 'architecture') as DisciplineKey;
      const versionNote = String(parsedUpload.fields.versionNote || 'نسخه جدید مدل BIM').trim().slice(0, 200);
      const clientElementsJson = parsedUpload.fields.clientElements;
      const clientSchedulesJson = parsedUpload.fields.clientSchedules;
      const clientStoriesJson = parsedUpload.fields.clientStories;
      const clientSchema = String(parsedUpload.fields.schemaVersion || '').trim().slice(0, 40);
      const clientHasQto = parsedUpload.fields.clientHasExplicitQuantities === 'true';
      const clientHasPsets = parsedUpload.fields.clientHasPropertySets === 'true';
      const clientUnitRaw = String(parsedUpload.fields.clientUnitDetected || '').trim();
      const clientUnitDetected: 'm' | 'mm' | 'ft' | 'unknown' | undefined =
        clientUnitRaw === 'm' || clientUnitRaw === 'mm' || clientUnitRaw === 'ft' || clientUnitRaw === 'unknown'
          ? clientUnitRaw
          : undefined;

      const clampCoord = (n: unknown) => {
        const num = Number(n);
        return Number.isFinite(num) ? Math.max(-500, Math.min(500, Math.round(num * 100) / 100)) : 0;
      };
      const clampDim = (n: unknown) => {
        const num = Number(n);
        return Number.isFinite(num) ? Math.max(0.05, Math.min(200, Math.round(num * 100) / 100)) : 1;
      };

      let sanitizedClientElements: BimElementQuantity[] = [];
      if (typeof clientElementsJson === 'string' && clientElementsJson.trim()) {
        try {
          const parsedClient = JSON.parse(clientElementsJson) as BimElementQuantity[];
          if (Array.isArray(parsedClient) && parsedClient.length > 0) {
            sanitizedClientElements = parsedClient.slice(0, 2000).map((el, idx) => {
              const dims: [number, number, number] = [
                clampDim(el.dimensions?.[0]),
                clampDim(el.dimensions?.[1]),
                clampDim(el.dimensions?.[2]),
              ];
              const pos: [number, number, number] = [
                clampCoord(el.position?.[0]),
                clampCoord(el.position?.[1]),
                clampCoord(el.position?.[2]),
              ];
              const ifcType = String(el.ifcType || 'IfcWall').slice(0, 40);
              const calc = computeElementTakeoffValue(ifcType, dims);
              const rawRot = Number(el.rotationY);
              const rotationY = Number.isFinite(rawRot) ? Math.round(rawRot * 10000) / 10000 : 0;
              const ifcExportedValue =
                el.ifcExportedValue !== undefined && Number.isFinite(Number(el.ifcExportedValue))
                  ? Math.round(Number(el.ifcExportedValue) * 1000) / 1000
                  : undefined;
              const geometryDerivedValue =
                el.geometryDerivedValue !== undefined && Number.isFinite(Number(el.geometryDerivedValue))
                  ? Math.round(Number(el.geometryDerivedValue) * 1000) / 1000
                  : calc.value;
              const quantityDiscrepancy =
                el.quantityDiscrepancy !== undefined && Number.isFinite(Number(el.quantityDiscrepancy))
                  ? Math.round(Number(el.quantityDiscrepancy) * 1000) / 1000
                  : undefined;
              return {
                globalId: String(el.globalId || `EL_${Date.now()}_${idx}`).slice(0, 64),
                expressId: Number.isFinite(Number(el.expressId)) ? Number(el.expressId) : idx + 1,
                name: String(el.name || `${ifcType} #${idx + 1}`).slice(0, 120),
                ifcType,
                ifcTypeName: el.ifcTypeName ? String(el.ifcTypeName).slice(0, 80) : undefined,
                storey: String(el.storey || 'طبقه همکف').slice(0, 60),
                quantityType: el.quantityType || calc.quantityType,
                originalUnit: el.originalUnit || calc.originalUnit,
                normalizedUnit: el.normalizedUnit || calc.normalizedUnit,
                value: Number.isFinite(Number(el.value)) && Number(el.value) >= 0 ? Math.round(Number(el.value) * 1000) / 1000 : calc.value,
                source: el.source || (ifcExportedValue !== undefined ? 'ifc_model' : 'geometry_derived'),
                originKind: 'ifc_reference',
                layerId: 'lyr_ifc_ref',
                layerName: 'مرجع IFC (فقط‌خواندنی)',
                ifcExportedValue,
                ifcQuantitySet: el.ifcQuantitySet ? String(el.ifcQuantitySet).slice(0, 80) : undefined,
                ifcQuantityName: el.ifcQuantityName ? String(el.ifcQuantityName).slice(0, 64) : undefined,
                ifcQuantities: sanitizeIfcQuantities(el.ifcQuantities),
                ifcPropertySets: sanitizeIfcPropertySets(el.ifcPropertySets),
                geometryDerivedValue,
                geometryMethod: el.geometryMethod ? String(el.geometryMethod).slice(0, 60) : undefined,
                quantityDiscrepancy,
                position: pos,
                dimensions: dims,
                rotationY,
                typeCode: el.typeCode ? String(el.typeCode).slice(0, 24) : undefined,
                material: el.material ? String(el.material).slice(0, 80) : undefined,
                psets: el.psets
                  ? {
                      isExternal: typeof el.psets.isExternal === 'boolean' ? el.psets.isExternal : undefined,
                      loadBearing: typeof el.psets.loadBearing === 'boolean' ? el.psets.loadBearing : undefined,
                      fireRating: el.psets.fireRating ? String(el.psets.fireRating).slice(0, 32) : undefined,
                      acousticRating: el.psets.acousticRating ? String(el.psets.acousticRating).slice(0, 32) : undefined,
                      reference: el.psets.reference ? String(el.psets.reference).slice(0, 32) : undefined,
                    }
                  : undefined,
              };
            });
          }
        } catch {
          // ignore invalid client JSON
        }
      }

      let sanitizedClientSchedules: BimExtractedSchedule[] = [];
      if (typeof clientSchedulesJson === 'string' && clientSchedulesJson.trim()) {
        try {
          sanitizedClientSchedules = sanitizeClientSchedules(JSON.parse(clientSchedulesJson));
        } catch {
          // ignore invalid schedules JSON
        }
      }

      let sanitizedClientStories: BimStoryLevel[] = [];
      if (typeof clientStoriesJson === 'string' && clientStoriesJson.trim()) {
        try {
          const parsedSt = JSON.parse(clientStoriesJson) as Array<Record<string, unknown>>;
          if (Array.isArray(parsedSt)) {
            sanitizedClientStories = parsedSt.slice(0, 40).map((st, idx) => ({
              id: String(st.id || `st_ifc_${idx}`).slice(0, 32),
              index: Number.isFinite(Number(st.index)) ? Number(st.index) : idx,
              name: String(st.name || `طبقه ${idx + 1}`).slice(0, 60),
              elevation: Number.isFinite(Number(st.elevation)) ? Math.round(Number(st.elevation) * 1000) / 1000 : idx * 3.2,
              heightToNext: Number.isFinite(Number(st.heightToNext))
                ? Math.max(1.5, Math.min(20, Math.round(Number(st.heightToNext) * 100) / 100))
                : 3.2,
              visible: st.visible !== false,
            }));
          }
        } catch {
          // ignore invalid stories JSON
        }
      }

      let extractedElements: BimElementQuantity[] = [];
      let extractedStories: BimStoryLevel[] = sanitizedClientStories;
      let extractedSchedules: BimExtractedSchedule[] = sanitizedClientSchedules;
      let schemaVersion = clientSchema || 'IFC4';
      let processingEngine: BimModelVersion['processingEngine'] = 'web_ifc';
      let sourceFormat: BimModelVersion['sourceFormat'] = 'ifc';
      let sourceSoftware: string | undefined;
      let importNotice: string | undefined;
      let sheets = getDefaultBimSheets(modelName);
      let validationReport: BimImportValidationReport | undefined;

      // Optional external IfcOpenShell/IfcDiff worker if configured (IFC only)
      if (lowerName.endsWith('.ifc') && process.env.IFC_WORKER_URL && process.env.IFC_WORKER_URL.trim().length > 8) {
        try {
          const workerForm = new FormData();
          const workerBuf = fs.readFileSync(file.tempPath);
          workerForm.append('file', new Blob([new Uint8Array(workerBuf)]), file.fileName);
          const wRes = await fetch(`${process.env.IFC_WORKER_URL.replace(/\/$/, '')}/parse`, {
            method: 'POST',
            body: workerForm,
          });
          if (wRes.ok) {
            const wJson = (await wRes.json()) as {
              schemaVersion?: string;
              elements?: BimElementQuantity[];
            };
            if (Array.isArray(wJson.elements) && wJson.elements.length > 0) {
              extractedElements = wJson.elements.map((el) => ({
                ...el,
                originKind: 'ifc_reference',
                layerId: el.layerId || 'lyr_ifc_ref',
                layerName: el.layerName || 'مرجع IFC (فقط‌خواندنی)',
              }));
              schemaVersion = wJson.schemaVersion || 'IFC4';
              processingEngine = 'ifc_openshell_worker';
              sourceFormat = 'ifc';
              sourceSoftware = 'IfcOpenShell Worker';
            }
          }
        } catch {
          // Fallback transparently to client web-ifc / unified parser
        }
      }

      if (extractedElements.length === 0) {
        // Read only a bounded <= 24 MB head slice from disk for header/entity inspection
        const inspectBytes = Math.min(file.sizeBytes, 24 * 1024 * 1024);
        const inspectBuf = Buffer.alloc(inspectBytes);
        if (inspectBytes > 0) {
          const fd = fs.openSync(file.tempPath, 'r');
          try {
            let offset = 0;
            while (offset < inspectBytes) {
              const read = fs.readSync(fd, inspectBuf, offset, inspectBytes - offset, offset);
              if (read <= 0) break;
              offset += read;
            }
          } finally {
            fs.closeSync(fd);
          }
        }
        const parsed = parseBimSourceFile(file.fileName, inspectBuf, sanitizedClientElements, {
          schedules: sanitizedClientSchedules,
          stories: sanitizedClientStories,
          hasExplicitQuantities: clientHasQto,
          hasPropertySets: clientHasPsets,
          unitDetected: clientUnitDetected,
        });
        validationReport = {
          ...parsed.validationReport,
          checksumSha256: fullSha256,
          byteLength: file.sizeBytes,
        };
        if (parsed.error) {
          return NextResponse.json(
            { error: parsed.error, validationReport },
            { status: 400 }
          );
        }
        extractedElements = parsed.elements;
        extractedStories = parsed.stories;
        extractedSchedules = parsed.schedules;
        schemaVersion = clientSchema || parsed.schemaVersion;
        processingEngine = parsed.processingEngine;
        sourceFormat = parsed.sourceFormat;
        sourceSoftware = parsed.sourceSoftware;
        importNotice = parsed.importNotice;
        sheets = parsed.sheets;
      }

      const safeExt = lowerName.split('.').pop()?.replace(/[^a-z0-9]/g, '') || 'ifc';
      const storageKey = promoteTempUploadToStorage(file.tempPath, createUniqueStorageKey('bim', safeExt));
      promotedKey = storageKey;
      const projectFileType = lowerName.endsWith('.ifc') ? 'IFC' : '3D';
      const mimeType = lowerName.endsWith('.ifc') ? 'application/x-step' : 'application/octet-stream';

      const version = await mutateDatabase((db) => {
        const bimFolder =
          db.folders.find((f) => f.projectId === projectId && f.name.includes('BIM')) ||
          db.folders.find((f) => f.projectId === projectId);

        // Link to project file versioning
        let projFile = db.files.find(
          (f) => f.projectId === projectId && (f.fileType === 'IFC' || f.fileType === '3D')
        );
        if (projFile) {
          const nextVer = projFile.currentVersion + 1;
          projFile.currentVersion = nextVer;
          projFile.updatedAt = now;
          projFile.versions.unshift({
            version: nextVer,
            fileName: file.fileName,
            sizeBytes: file.sizeBytes,
            mimeType,
            storageKey,
            uploadedBy: access.user.id,
            uploadedAt: now,
            note: versionNote,
          });
        } else {
          projFile = {
            id: `fil_${Date.now()}_bim`,
            projectId,
            folderId: bimFolder?.id || '',
            name: file.fileName,
            fileType: projectFileType,
            currentVersion: 1,
            updatedAt: now,
            versions: [
              {
                version: 1,
                fileName: file.fileName,
                sizeBytes: file.sizeBytes,
                mimeType,
                storageKey,
                uploadedBy: access.user.id,
                uploadedAt: now,
                note: versionNote,
              },
            ],
          };
          db.files.unshift(projFile);
        }

        const existingVersions = db.bimVersions.filter(
          (b) => b.projectId === projectId && b.discipline === discipline
        );
        const nextNum =
          existingVersions.reduce((max, b) => Math.max(max, b.versionNumber), 0) + 1;

        const modelVer: BimModelVersion = {
          id: `bim_${Date.now()}`,
          projectId,
          modelName,
          discipline,
          versionNumber: nextNum,
          versionNote,
          status: 'ready',
          processingEngine,
          sourceFormat,
          sourceSoftware,
          importNotice,
          checksumSha256: fullSha256,
          byteLength: file.sizeBytes,
          validationReport,
          sheets,
          schedules: extractedSchedules,
          stories: extractedStories.length > 0 ? extractedStories : undefined,
          fileId: projFile.id,
          fileName: file.fileName,
          schemaVersion,
          elements: extractedElements,
          uploadedBy: access.user.id,
          uploadedAt: now,
        };
        db.bimVersions.unshift(modelVer);

        db.auditEvents.unshift({
          id: `aud_${Date.now()}_bim`,
          projectId,
          actorId: access.user.id,
          actorLabel: access.user.fullName,
          eventType: 'bim_updated',
          title: `بارگذاری نسخه جدید مدل BIM (${safeExt.toUpperCase()})`,
          referenceLabel: `${modelName} — نسخه ${nextNum} (${file.fileName})`,
          createdAt: now,
        });

        db.activityEvents.unshift({
          id: `act_${Date.now()}_bim`,
          projectId,
          userId: access.user.id,
          category: 'upload',
          actionLabel: `بارگذاری مدل BIM «${file.fileName}»`,
          outcome: 'success',
          source: 'server_observed',
          verificationStatus: 'verified',
          referenceType: 'bim',
          referenceId: modelVer.id,
          detail: `${extractedElements.length} عنصر از فایل ${schemaVersion} استخراج و ذخیره شد.`,
          createdAt: now,
        });

        return modelVer;
      });

      promotedKey = null;
      return NextResponse.json({ bimVersion: version }, { status: 201 });
    } catch (err) {
      if (promotedKey) deleteUploadedBuffer(promotedKey);
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'خطا در ذخیره‌سازی مدل یا فهرست‌بها.' },
        { status: 500 }
      );
    } finally {
      parsedUpload.cleanup();
    }
  }

  // JSON actions
  const body = (await req.json().catch(() => ({}))) as {
    action?:
      | 'manual_quantity_correction'
      | 'save_edited_version'
      | 'create_blank_model'
      | 'confirm_catalog'
      | 'add_custom_rate'
      | 'save_mapping'
      | 'calculate_cost_estimate'
      | 'library_create_type'
      | 'library_duplicate_type'
      | 'library_save_type_draft'
      | 'library_publish_type'
      | 'library_archive_type'
      | 'library_delete_type'
      | 'library_save_favorite'
      | 'library_delete_favorite'
      | 'library_toggle_layer_lock'
      | 'library_save_view'
      | 'library_delete_view'
      | 'coordinates_update_project_origin'
      | 'coordinates_update_survey'
      | 'coordinates_rollback'
      | 'apply_sheets_manifest'
      | 'delete_bim_sheet'
      | 'delete_bim_schedule';
    projectId?: string;
    manifestJson?: string;
    sheetId?: string;
    scheduleId?: string;
    // Save edited BIM version
    baseVersionId?: string;
    modelName?: string;
    versionNote?: string;
    elements?: BimElementQuantity[];
    stories?: Array<{
      id?: string;
      index?: number;
      name?: string;
      elevation?: number;
      heightToNext?: number;
      visible?: boolean;
    }>;
    // Manual quantity correction
    versionId?: string;
    globalId?: string;
    correctedValue?: number;
    reason?: string;
    // Catalog
    catalogId?: string;
    code?: string;
    description?: string;
    unit?: string;
    rateRial?: number;
    scope?: ScheduleOfRatesItem['scope'];
    discipline?: string;
    // Mapping
    elementGlobalId?: string;
    elementName?: string;
    modelUnit?: string;
    rateItemId?: string;
    demolitionRateItemId?: string;
    reinstatementRateItemId?: string;
    evidenceNote?: string;
    // Cost estimate
    estimateId?: string;
    decisionId?: string;
    title?: string;
    baselineVersionId?: string;
    revisedVersionId?: string;
    constructionStage?: ConstructionStage;
    installedRatio?: number;
    focusGlobalIds?: string[];
    submitForApproval?: boolean;
    // Element Library payloads
    typeId?: string;
    name?: string;
    category?: BimLibraryCategory;
    templateId?: string;
    materialId?: string;
    compositeId?: string;
    profileId?: string;
    defaultLayerId?: string;
    thicknessM?: number;
    heightM?: number;
    widthM?: number;
    fireRating?: string;
    isExternal?: boolean;
    loadBearing?: boolean;
    favoriteId?: string;
    baseOffsetM?: number;
    referenceLine?: 'center' | 'outer' | 'inner' | 'core_outer' | 'core_inner';
    geometryMethod?: 'single' | 'chained' | 'rectangle';
    layerId?: string;
    locked?: boolean;
    savedView?: Omit<BimSavedView, 'id' | 'projectId' | 'createdBy' | 'createdAt'>;
    savedViewId?: string;
    // Coordinate System & Survey payloads
    expectedRevision?: number;
    internalAnchor?: Vec3;
    targetSurvey?: Vec3;
    secondInternalPoint?: Vec3;
    secondSurveyPoint?: Vec3;
    rotationDeg?: number;
    scale?: number;
    horizontalCrs?: string;
    verticalDatum?: string;
    verticalStatus?: 'known' | 'assumed' | 'unspecified';
    toleranceMeters?: number;
    sourceNote?: string;
    note?: string;
    targetRevision?: number;
  };

  if (!body.projectId || !body.action) {
    return NextResponse.json({ error: 'پروژه و نوع عملیات BIM الزامی است.' }, { status: 400 });
  }

  const access = requireProjectAccess(req, body.projectId, 'manage_bim', await readDatabaseAsync());
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const now = new Date().toISOString();

  if (body.action === 'manual_quantity_correction') {
    if (!body.versionId || !body.globalId || body.correctedValue === undefined || !body.reason?.trim()) {
      return NextResponse.json(
        { error: 'نسخه مدل، عنصر، مقدار جدید و دلیل اصلاح دستی الزامی است.' },
        { status: 400 }
      );
    }
    const updated = await mutateDatabase((db) => {
      const ver = db.bimVersions.find(
        (v) => v.id === body.versionId && v.projectId === body.projectId
      );
      if (!ver) return null;
      const el = ver.elements.find((e) => e.globalId === body.globalId);
      if (!el) return null;
      const prevVal = el.value;
      const nextVal = Math.max(0, Math.round(Number(body.correctedValue) * 100) / 100);
      el.value = nextVal;
      el.source = 'manual_correction';
      el.missingQuantity = false;
      el.manualCorrection = {
        previousValue: prevVal,
        correctedValue: nextVal,
        reason: body.reason!.trim(),
        authorId: access.user.id,
        correctedAt: now,
      };

      db.auditEvents.unshift({
        id: `aud_${Date.now()}_qty`,
        projectId: body.projectId!,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'bim_updated',
        title: 'اصلاح دستی متره عنصر BIM',
        referenceLabel: `${el.name} (نسخه ${ver.versionNumber})`,
        beforeValue: `${prevVal} ${el.normalizedUnit}`,
        afterValue: `${nextVal} ${el.normalizedUnit} · دلیل: ${body.reason!.trim()}`,
        createdAt: now,
      });
      return ver;
    });
    if (!updated) return NextResponse.json({ error: 'نسخه یا عنصر مدل یافت نشد.' }, { status: 404 });
    return NextResponse.json({ bimVersion: updated });
  }

  if (body.action === 'save_edited_version' || body.action === 'create_blank_model') {
    const isBlankCreate = body.action === 'create_blank_model';
    if (!Array.isArray(body.elements) || (!isBlankCreate && body.elements.length === 0)) {
      return NextResponse.json(
        { error: 'حداقل یک عنصر BIM برای ذخیره نسخه ویرایش‌شده الزامی است.' },
        { status: 400 }
      );
    }

    const clampCoord = (n: unknown) => {
      const num = Number(n);
      return Number.isFinite(num) ? Math.max(-500, Math.min(500, Math.round(num * 100) / 100)) : 0;
    };
    const clampDim = (n: unknown) => {
      const num = Number(n);
      return Number.isFinite(num) ? Math.max(0.05, Math.min(200, Math.round(num * 100) / 100)) : 1;
    };

    const sanitizedElements: BimElementQuantity[] = body.elements.slice(0, 2000).map((el, idx) => {
      const dims: [number, number, number] = [
        clampDim(el.dimensions?.[0]),
        clampDim(el.dimensions?.[1]),
        clampDim(el.dimensions?.[2]),
      ];
      const pos: [number, number, number] = [
        clampCoord(el.position?.[0]),
        clampCoord(el.position?.[1]),
        clampCoord(el.position?.[2]),
      ];
      const ifcType = String(el.ifcType || 'IfcWall').slice(0, 40);
      const calc = computeElementTakeoffValue(ifcType, dims);
      const rawRot = Number(el.rotationY);
      const rotationY = Number.isFinite(rawRot) ? Math.round(rawRot * 10000) / 10000 : 0;
      return {
        globalId: String(el.globalId || `EDIT_${Date.now()}_${idx}`).slice(0, 64),
        expressId: Number.isFinite(Number(el.expressId)) ? Number(el.expressId) : 900 + idx,
        name: String(el.name || `${ifcType} #${idx + 1}`).slice(0, 120),
        ifcType,
        storey: String(el.storey || 'طبقه همکف').slice(0, 60),
        quantityType: el.quantityType || calc.quantityType,
        originalUnit: el.originalUnit || calc.originalUnit,
        normalizedUnit: el.normalizedUnit || calc.normalizedUnit,
        value: Number.isFinite(Number(el.value)) && Number(el.value) >= 0 ? Math.round(Number(el.value) * 100) / 100 : calc.value,
        source: el.source || 'geometry_derived',
        originKind: el.originKind === 'ifc_reference' ? 'ifc_reference' : 'native',
        layerId: el.layerId ? String(el.layerId).slice(0, 40) : undefined,
        typeId: el.typeId ? String(el.typeId).slice(0, 60) : undefined,
        typeRevision: Number.isFinite(Number(el.typeRevision)) ? Number(el.typeRevision) : undefined,
        typeRevisionPolicy: el.typeRevisionPolicy === 'pinned' ? 'pinned' : el.typeRevisionPolicy === 'follow_type' ? 'follow_type' : undefined,
        ifcExportedValue: Number.isFinite(Number(el.ifcExportedValue)) ? Number(el.ifcExportedValue) : undefined,
        ifcQuantitySet: el.ifcQuantitySet ? String(el.ifcQuantitySet).slice(0, 80) : undefined,
        ifcQuantityName: el.ifcQuantityName ? String(el.ifcQuantityName).slice(0, 64) : undefined,
        ifcQuantities: sanitizeIfcQuantities(el.ifcQuantities),
        ifcPropertySets: sanitizeIfcPropertySets(el.ifcPropertySets),
        ifcTypeName: el.ifcTypeName ? String(el.ifcTypeName).slice(0, 80) : undefined,
        geometryDerivedValue: Number.isFinite(Number(el.geometryDerivedValue)) ? Number(el.geometryDerivedValue) : undefined,
        geometryMethod: el.geometryMethod ? String(el.geometryMethod).slice(0, 60) : undefined,
        quantityDiscrepancy: Number.isFinite(Number(el.quantityDiscrepancy)) ? Number(el.quantityDiscrepancy) : undefined,
        polygon2D: Array.isArray(el.polygon2D) ? el.polygon2D.slice(0, 64) : undefined,
        holes2D: Array.isArray(el.holes2D) ? el.holes2D.slice(0, 12) : undefined,
        position: pos,
        dimensions: dims,
        rotationY,
        compositeId: el.compositeId ? String(el.compositeId).slice(0, 40) : undefined,
        layerName: el.layerName ? String(el.layerName).slice(0, 60) : undefined,
        baseOffset: Number.isFinite(Number(el.baseOffset))
          ? Math.max(-5, Math.min(5, Math.round(Number(el.baseOffset) * 100) / 100))
          : undefined,
        topLinkedStory: el.topLinkedStory ? String(el.topLinkedStory).slice(0, 60) : undefined,
        typeCode: el.typeCode ? String(el.typeCode).slice(0, 24) : undefined,
        material: el.material ? String(el.material).slice(0, 80) : undefined,
        psets: el.psets
          ? {
              isExternal: typeof el.psets.isExternal === 'boolean' ? el.psets.isExternal : undefined,
              loadBearing: typeof el.psets.loadBearing === 'boolean' ? el.psets.loadBearing : undefined,
              fireRating: el.psets.fireRating ? String(el.psets.fireRating).slice(0, 32) : undefined,
              acousticRating: el.psets.acousticRating ? String(el.psets.acousticRating).slice(0, 32) : undefined,
              reference: el.psets.reference ? String(el.psets.reference).slice(0, 32) : undefined,
            }
          : undefined,
      };
    });

    const rawStories = Array.isArray((body as { stories?: unknown }).stories)
      ? ((body as { stories?: Array<Record<string, unknown>> }).stories ?? []).slice(0, 30)
      : undefined;
    const sanitizedStories = rawStories
      ? rawStories.map((st, idx) => ({
          id: String(st.id || `st_${idx}`).slice(0, 32),
          index: Number.isFinite(Number(st.index)) ? Number(st.index) : idx,
          name: String(st.name || `طبقه ${idx + 1}`).slice(0, 60),
          elevation: Number.isFinite(Number(st.elevation))
            ? Math.max(-50, Math.min(200, Math.round(Number(st.elevation) * 100) / 100))
            : idx * 3.2,
          heightToNext: Number.isFinite(Number(st.heightToNext))
            ? Math.max(2, Math.min(10, Math.round(Number(st.heightToNext) * 100) / 100))
            : 3.2,
          visible: st.visible !== false,
        }))
      : undefined;

    const result = await mutateDatabase((db) => {
      const baseVer =
        db.bimVersions.find(
          (v) => v.id === body.baseVersionId && v.projectId === body.projectId
        ) || db.bimVersions.find((v) => v.projectId === body.projectId);

      // Server-side Layer Lock & IFC Reference immutability enforcement
      const projLib = db.bimLibraries?.[body.projectId!] || createDefaultBimLibrary(body.projectId!);
      if (!isBlankCreate && baseVer) {
        const nextById = new Map(sanitizedElements.map((e) => [e.globalId, e]));
        const prevById = new Map(baseVer.elements.map((e) => [e.globalId, e]));
        const elementChanged = (a: BimElementQuantity, b: BimElementQuantity) =>
          a.name !== b.name ||
          a.storey !== b.storey ||
          a.material !== b.material ||
          Math.abs(a.value - b.value) > 0.01 ||
          Math.abs((a.rotationY ?? 0) - (b.rotationY ?? 0)) > 0.001 ||
          a.position.some((v, i) => Math.abs(v - b.position[i]) > 0.005) ||
          a.dimensions.some((v, i) => Math.abs(v - b.dimensions[i]) > 0.005);

        for (const prev of baseVer.elements) {
          const lockCheck = isLayerLockedForElement(prev, projLib.layers);
          if (!lockCheck.locked) continue;
          const next = nextById.get(prev.globalId);
          if (!next || elementChanged(prev, next)) {
            return { lockedError: lockCheck.reason || 'ویرایش روی لایه قفل‌شده یا مرجع IFC مجاز نیست.' };
          }
        }
        for (const next of sanitizedElements) {
          if (!prevById.has(next.globalId)) {
            const lockCheck = isLayerLockedForElement(next, projLib.layers);
            if (lockCheck.locked) {
              return { lockedError: lockCheck.reason || 'افزودن عنصر روی لایه قفل‌شده مجاز نیست.' };
            }
          }
        }
      }

      const discipline: DisciplineKey = baseVer?.discipline || 'architecture';
      const existingVersions = db.bimVersions.filter(
        (b) => b.projectId === body.projectId && b.discipline === discipline
      );
      const nextNum = existingVersions.reduce((max, b) => Math.max(max, b.versionNumber), 0) + 1;
      const modelName = (body.modelName?.trim() || baseVer?.modelName || 'مدل معماری').slice(0, 120);
      const versionNote = (
        body.versionNote?.trim() || `ویرایش مستقیم در محیط سه‌بعدی (بر مبنای نسخه ${baseVer?.versionNumber ?? 1})`
      ).slice(0, 200);

      const newVer: BimModelVersion = {
        id: `bim_${Date.now()}`,
        projectId: body.projectId!,
        modelName,
        discipline,
        versionNumber: nextNum,
        versionNote,
        status: 'ready',
        processingEngine: baseVer?.processingEngine || 'web_ifc',
        sourceFormat: baseVer?.sourceFormat || 'ifc',
        sourceSoftware: baseVer?.sourceSoftware || 'Jointwork BIM Workbench',
        checksumSha256: baseVer?.checksumSha256,
        byteLength: baseVer?.byteLength,
        validationReport: baseVer?.validationReport,
        sheets: baseVer?.sheets || getDefaultBimSheets(modelName),
        schedules: baseVer?.schedules,
        stories: sanitizedStories || baseVer?.stories,
        fileId: baseVer?.fileId || '',
        fileName: baseVer?.fileName || `${modelName}-v${nextNum}.ifc`,
        schemaVersion: baseVer?.schemaVersion || 'IFC4',
        elements: sanitizedElements,
        uploadedBy: access.user.id,
        uploadedAt: now,
      };
      db.bimVersions.unshift(newVer);

      db.auditEvents.unshift({
        id: `aud_${Date.now()}_bim_edit`,
        projectId: body.projectId!,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'bim_updated',
        title: 'ذخیره نسخه ویرایش‌شده مدل BIM',
        referenceLabel: `${modelName} — نسخه ${nextNum}`,
        afterValue: `${sanitizedElements.length} عنصر (${versionNote})`,
        createdAt: now,
      });

      db.activityEvents.unshift({
        id: `act_${Date.now()}_bim_edit`,
        projectId: body.projectId!,
        userId: access.user.id,
        category: 'submission',
        actionLabel: `ثبت نسخه ویرایش‌شده BIM (نسخه ${nextNum})`,
        outcome: 'success',
        source: 'server_observed',
        verificationStatus: 'verified',
        referenceType: 'bim',
        referenceId: newVer.id,
        detail: `${sanitizedElements.length} عنصر در میزکار BIM ذخیره شد.`,
        createdAt: now,
      });

      return { bimVersion: newVer };
    });

    if ('lockedError' in result) {
      return NextResponse.json({ error: result.lockedError }, { status: 423 });
    }
    return NextResponse.json({ bimVersion: result.bimVersion }, { status: 201 });
  }

  if (body.action === 'confirm_catalog') {
    if (!body.catalogId) {
      return NextResponse.json({ error: 'شناسه فهرست‌بها الزامی است.' }, { status: 400 });
    }
    const catalog = await mutateDatabase((db) => {
      const cat = db.rateCatalogs.find(
        (c) => c.id === body.catalogId && c.projectId === body.projectId
      );
      if (!cat) return null;
      cat.status = 'confirmed';
      cat.confirmedBy = access.user.id;
      cat.confirmedAt = now;
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_catc`,
        projectId: body.projectId!,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'bim_updated',
        title: 'تأیید رسمی نسخه فهرست‌بها',
        referenceLabel: `${cat.title} (${cat.yearVersion})`,
        afterValue: 'تأییدشده',
        createdAt: now,
      });
      return cat;
    });
    if (!catalog) return NextResponse.json({ error: 'فهرست‌بها یافت نشد.' }, { status: 404 });
    return NextResponse.json({ catalog });
  }

  if (body.action === 'add_custom_rate') {
    if (!body.catalogId || !body.code?.trim() || !body.description?.trim() || !body.unit?.trim() || !body.rateRial) {
      return NextResponse.json(
        { error: 'کد ردیف، شرح، واحد و نرخ مصوب (ریال) الزامی است.' },
        { status: 400 }
      );
    }
    const catalog = await mutateDatabase((db) => {
      const cat = db.rateCatalogs.find(
        (c) => c.id === body.catalogId && c.projectId === body.projectId
      );
      if (!cat) return null;
      const item: ScheduleOfRatesItem = {
        id: `sri_custom_${Date.now()}`,
        code: body.code!.trim(),
        description: body.description!.trim(),
        unit: body.unit!.trim(),
        rateRial: Math.max(0, Math.round(Number(body.rateRial))),
        scope: body.scope || 'installed_work',
        discipline: body.discipline?.trim() || 'معماری (خارج از فهرست)',
        isCustomApproved: true,
        approvedBy: access.user.id,
      };
      cat.items.push(item);
      cat.validationSummary.totalRows += 1;
      cat.validationSummary.validRows += 1;
      return cat;
    });
    if (!catalog) return NextResponse.json({ error: 'فهرست‌بها یافت نشد.' }, { status: 404 });
    return NextResponse.json({ catalog });
  }

  if (body.action === 'save_mapping') {
    if (!body.elementGlobalId || !body.catalogId || !body.rateItemId) {
      return NextResponse.json({ error: 'عنصر، فهرست‌بها و ردیف نرخ الزامی است.' }, { status: 400 });
    }
    const mapping = await mutateDatabase((db) => {
      const cat = db.rateCatalogs.find(
        (c) => c.id === body.catalogId && c.projectId === body.projectId
      );
      const rateItem = cat?.items.find((i) => i.id === body.rateItemId);
      if (!cat || !rateItem) return null;

      const modelUnit = (body.modelUnit || 'مترمربع').trim();
      const unitConflict = !areUnitsEquivalent(modelUnit, rateItem.unit);

      let existing = db.bimMappings.find(
        (m) =>
          m.projectId === body.projectId &&
          m.elementGlobalId === body.elementGlobalId &&
          m.catalogId === body.catalogId
      );
      if (existing) {
        existing.rateItemId = rateItem.id;
        existing.demolitionRateItemId = body.demolitionRateItemId || existing.demolitionRateItemId;
        existing.reinstatementRateItemId =
          body.reinstatementRateItemId || existing.reinstatementRateItemId;
        existing.modelUnit = modelUnit;
        existing.unitConflict = unitConflict;
        existing.evidenceNote = body.evidenceNote?.trim() || existing.evidenceNote;
        existing.confirmed = !unitConflict;
        existing.confirmedBy = access.user.id;
        existing.confirmedAt = now;
      } else {
        existing = {
          id: `map_${Date.now()}`,
          projectId: body.projectId!,
          elementGlobalId: body.elementGlobalId!,
          elementName: body.elementName || body.elementGlobalId!,
          modelUnit,
          catalogId: cat.id,
          rateItemId: rateItem.id,
          demolitionRateItemId: body.demolitionRateItemId,
          reinstatementRateItemId: body.reinstatementRateItemId,
          evidenceNote: body.evidenceNote?.trim() || 'تطبیق تأییدشده توسط کارشناس پروژه',
          unitConflict,
          confirmed: !unitConflict,
          confirmedBy: access.user.id,
          confirmedAt: now,
        };
        db.bimMappings.unshift(existing);
      }
      return existing;
    });
    if (!mapping) return NextResponse.json({ error: 'فهرست‌بها یا ردیف انتخابی یافت نشد.' }, { status: 404 });
    return NextResponse.json({ mapping });
  }

  if (body.action === 'calculate_cost_estimate') {
    if (!body.baselineVersionId || !body.revisedVersionId || !body.catalogId || !body.constructionStage) {
      return NextResponse.json(
        { error: 'نسخه مبنا، نسخه جدید، فهرست‌بها و وضعیت اجرای کار الزامی است.' },
        { status: 400 }
      );
    }

    const outcome = await mutateDatabase((db) => {
      const baseVer = db.bimVersions.find(
        (v) => v.id === body.baselineVersionId && v.projectId === body.projectId
      );
      const revVer = db.bimVersions.find(
        (v) => v.id === body.revisedVersionId && v.projectId === body.projectId
      );
      const catalog = db.rateCatalogs.find(
        (c) => c.id === body.catalogId && c.projectId === body.projectId
      );
      if (!baseVer || !revVer || !catalog) {
        return { error: 'نسخه‌های مدل یا فهرست‌بها یافت نشدند.', status: 404 as const };
      }

      const comparisonRows = compareBimVersions(baseVer, revVer);
      const projectMappings = db.bimMappings.filter((m) => m.projectId === body.projectId);
      const calc = calculateStageAwareCostEstimate({
        comparisonRows,
        mappings: projectMappings,
        catalog,
        stage: body.constructionStage!,
        installedRatio: body.installedRatio ?? 0.5,
        focusGlobalIds: body.focusGlobalIds,
      });

      const status: ChangeCostEstimate['status'] = body.submitForApproval ? 'submitted' : 'draft';
      let est = body.estimateId
        ? db.costEstimates.find((e) => e.id === body.estimateId && e.projectId === body.projectId)
        : undefined;

      if (est) {
        est.version += 1;
        est.baselineVersionId = baseVer.id;
        est.revisedVersionId = revVer.id;
        est.catalogId = catalog.id;
        est.constructionStage = body.constructionStage!;
        est.installedRatio = body.installedRatio ?? est.installedRatio;
        est.lines = calc.lines;
        est.netCostRial = calc.netCostRial;
        est.unresolvedItems = calc.unresolvedItems;
        est.isSamplePricing = Boolean(catalog.isSampleData);
        est.status = status;
        est.calculatedAt = now;
        est.updatedBy = access.user.id;
        if (body.decisionId) est.decisionId = body.decisionId;
        est.versions.unshift({
          version: est.version,
          stage: est.constructionStage,
          netCostRial: est.netCostRial,
          lines: est.lines,
          savedAt: now,
          status,
        });
      } else {
        est = {
          id: `est_${Date.now()}`,
          projectId: body.projectId!,
          decisionId: body.decisionId,
          title: body.title?.trim() || `برآورد هزینه تغییر (${baseVer.modelName})`,
          baselineVersionId: baseVer.id,
          revisedVersionId: revVer.id,
          catalogId: catalog.id,
          constructionStage: body.constructionStage!,
          installedRatio: body.installedRatio ?? 0.5,
          lines: calc.lines,
          netCostRial: calc.netCostRial,
          unresolvedItems: calc.unresolvedItems,
          isSamplePricing: Boolean(catalog.isSampleData),
          status,
          version: 1,
          versions: [
            {
              version: 1,
              stage: body.constructionStage!,
              netCostRial: calc.netCostRial,
              lines: calc.lines,
              savedAt: now,
              status,
            },
          ],
          calculatedAt: now,
          updatedBy: access.user.id,
        };
        db.costEstimates.unshift(est);
      }

      if (est.decisionId) {
        const dec = db.decisions.find((d) => d.id === est!.decisionId);
        if (dec) dec.linkedEstimateId = est.id;
      }

      db.auditEvents.unshift({
        id: `aud_${Date.now()}_est`,
        projectId: body.projectId!,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'estimate_updated',
        title: body.submitForApproval ? 'ارسال برآورد هزینه تغییر برای بررسی' : 'محاسبه و ذخیره برآورد هزینه تغییر',
        referenceLabel: `${est.title} (نسخه ${est.version})`,
        afterValue: `${Math.round(est.netCostRial / 10).toLocaleString('en-US')} تومان`,
        createdAt: now,
      });

      return { estimate: est };
    });

    if ('error' in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json(outcome);
  }

  /* ================= ELEMENT LIBRARY & LAYERS ================= */
  if (
    body.action === 'library_create_type' ||
    body.action === 'library_duplicate_type' ||
    body.action === 'library_save_type_draft' ||
    body.action === 'library_publish_type' ||
    body.action === 'library_archive_type' ||
    body.action === 'library_delete_type' ||
    body.action === 'library_save_favorite' ||
    body.action === 'library_delete_favorite' ||
    body.action === 'library_toggle_layer_lock' ||
    body.action === 'library_save_view' ||
    body.action === 'library_delete_view'
  ) {
    const pid = body.projectId!;
    const outcome = await mutateDatabase((db) => {
      if (!db.bimLibraries) db.bimLibraries = {};
      if (!db.bimLibraries[pid]) db.bimLibraries[pid] = createDefaultBimLibrary(pid);
      const lib = db.bimLibraries[pid];
      const latestVer = db.bimVersions.find((v) => v.projectId === pid);

      if (body.action === 'library_create_type') {
        const name = (body.name || '').trim().slice(0, 120);
        const category = body.category || 'wall';
        if (!name) return { error: 'نام تیپ المان الزامی است.', status: 400 as const };
        const tpl = lib.templates.find((t) => t.id === body.templateId) || lib.templates.find((t) => t.category === category)!;
        const thicknessM = Math.max(tpl.constraints.minThicknessM, Math.min(tpl.constraints.maxThicknessM, Number(body.thicknessM) || 0.2));
        const heightM = Math.max(tpl.constraints.minHeightM, Math.min(tpl.constraints.maxHeightM, Number(body.heightM) || 3.0));
        const newType: BimElementType = {
          id: `type_${Date.now().toString(36)}`,
          projectId: pid,
          code: (body.code || `${category.slice(0, 2).toUpperCase()}-${lib.types.length + 1}`).trim().slice(0, 24),
          name,
          category,
          templateId: tpl.id,
          status: 'draft',
          revision: 1,
          authorId: access.user.id,
          updatedAt: now,
          materialId: body.materialId || lib.materials[0]?.id || 'mat_concrete_c30',
          compositeId: body.compositeId,
          profileId: body.profileId,
          defaultLayerId: body.defaultLayerId || 'lyr_wall_ext',
          defaultParams: {
            thicknessM,
            heightM,
            widthM: body.widthM ? Math.max(0.1, Number(body.widthM)) : undefined,
            referenceLine: body.referenceLine || 'center',
            fireRating: body.fireRating?.slice(0, 24) || 'REI 90',
            isExternal: Boolean(body.isExternal),
            loadBearing: Boolean(body.loadBearing),
          },
        };
        lib.types.unshift(newType);
        db.auditEvents.unshift({
          id: `aud_${Date.now()}_lib`,
          projectId: pid,
          actorId: access.user.id,
          actorLabel: access.user.fullName,
          eventType: 'bim_updated',
          title: 'ایجاد تیپ جدید در کتابخانه المان‌ها',
          referenceLabel: `${newType.code} — ${newType.name}`,
          afterValue: 'پیش‌نویس (نسخه ۱)',
          createdAt: now,
        });
        return { library: lib, elementType: newType };
      }

      if (body.action === 'library_duplicate_type') {
        const src = lib.types.find((t) => t.id === body.typeId);
        if (!src) return { error: 'تیپ مبدا برای تکثیر یافت نشد.', status: 404 as const };
        const copy: BimElementType = {
          ...src,
          id: `type_${Date.now().toString(36)}_dup`,
          code: `${src.code}-COPY`.slice(0, 24),
          name: (body.name?.trim() || `${src.name} (کپی)`).slice(0, 120),
          status: 'draft',
          revision: 1,
          authorId: access.user.id,
          updatedAt: now,
          defaultParams: { ...src.defaultParams },
          draftPatch: undefined,
        };
        lib.types.unshift(copy);
        return { library: lib, elementType: copy };
      }

      if (body.action === 'library_save_type_draft') {
        const target = lib.types.find((t) => t.id === body.typeId);
        if (!target) return { error: 'تیپ المان یافت نشد.', status: 404 as const };
        target.draftPatch = {
          name: body.name?.trim() || target.draftPatch?.name || target.name,
          thicknessM: body.thicknessM !== undefined ? Math.max(0.05, Number(body.thicknessM)) : target.draftPatch?.thicknessM ?? target.defaultParams.thicknessM,
          heightM: body.heightM !== undefined ? Math.max(0.08, Number(body.heightM)) : target.draftPatch?.heightM ?? target.defaultParams.heightM,
          widthM: body.widthM !== undefined ? Math.max(0.1, Number(body.widthM)) : target.draftPatch?.widthM ?? target.defaultParams.widthM,
          materialId: body.materialId || target.draftPatch?.materialId || target.materialId,
          compositeId: body.compositeId ?? target.draftPatch?.compositeId ?? target.compositeId,
          profileId: body.profileId ?? target.draftPatch?.profileId ?? target.profileId,
          defaultLayerId: body.defaultLayerId || target.draftPatch?.defaultLayerId || target.defaultLayerId,
          fireRating: body.fireRating ?? target.draftPatch?.fireRating ?? target.defaultParams.fireRating,
          editedBy: access.user.id,
          editedAt: now,
        };
        target.updatedAt = now;
        return { library: lib, elementType: target };
      }

      if (body.action === 'library_publish_type') {
        const idx = lib.types.findIndex((t) => t.id === body.typeId);
        if (idx < 0) return { error: 'تیپ المان یافت نشد.', status: 404 as const };
        const synced = publishTypeAndSyncInstances(
          lib.types[idx],
          latestVer?.elements || [],
          access.user.id,
          now
        );
        lib.types[idx] = synced.publishedType;
        if (latestVer && synced.updatedCount > 0) {
          latestVer.elements = synced.updatedElements;
        }
        db.auditEvents.unshift({
          id: `aud_${Date.now()}_pub`,
          projectId: pid,
          actorId: access.user.id,
          actorLabel: access.user.fullName,
          eventType: 'bim_updated',
          title: 'انتشار نسخه جدید تیپ المان BIM',
          referenceLabel: `${synced.publishedType.code} (نسخه ${synced.publishedType.revision})`,
          afterValue: `${synced.updatedCount} نمونه پیرو به‌روزرسانی شد، ${synced.pinnedSkippedCount} نمونه قفل‌شده بدون تغییر ماند.`,
          createdAt: now,
        });
        return {
          library: lib,
          elementType: synced.publishedType,
          bimVersion: latestVer || null,
          updatedCount: synced.updatedCount,
          pinnedSkippedCount: synced.pinnedSkippedCount,
        };
      }

      if (body.action === 'library_archive_type') {
        const target = lib.types.find((t) => t.id === body.typeId);
        if (!target) return { error: 'تیپ المان یافت نشد.', status: 404 as const };
        target.status = target.status === 'archived' ? 'published' : 'archived';
        target.updatedAt = now;
        return { library: lib, elementType: target };
      }

      if (body.action === 'library_delete_type') {
        const targetIdx = lib.types.findIndex((t) => t.id === body.typeId);
        if (targetIdx < 0) return { error: 'تیپ المان یافت نشد.', status: 404 as const };
        const allProjectEls = db.bimVersions
          .filter((v) => v.projectId === pid)
          .flatMap((v) => v.elements);
        const check = canDeleteElementType(body.typeId!, allProjectEls);
        if (!check.allowed) {
          return { error: check.reason || 'این تیپ در مدل ارجاع دارد و قابل حذف نیست.', status: 409 as const };
        }
        lib.types.splice(targetIdx, 1);
        return { library: lib };
      }

      if (body.action === 'library_save_favorite') {
        const typeDef = lib.types.find((t) => t.id === body.typeId);
        if (!typeDef) return { error: 'تیپ انتخابی برای ذخیره مورد دلخواه یافت نشد.', status: 404 as const };
        const fav = buildSanitizedFavorite({
          projectId: pid,
          ownerId: access.user.id,
          name: body.name || `دلخواه — ${typeDef.name}`,
          typeDef,
          baseOffsetM: body.baseOffsetM,
          referenceLine: body.referenceLine,
          geometryMethod: body.geometryMethod,
        });
        lib.favorites.unshift(fav);
        return { library: lib, favorite: fav };
      }

      if (body.action === 'library_delete_favorite') {
        lib.favorites = lib.favorites.filter((f) => f.id !== body.favoriteId);
        return { library: lib };
      }

      if (body.action === 'library_toggle_layer_lock') {
        const layer = lib.layers.find((l) => l.id === body.layerId);
        if (!layer) return { error: 'لایه یافت نشد.', status: 404 as const };
        if (layer.id === 'lyr_ifc_ref') {
          return { error: 'لایه «مرجع IFC (فقط‌خواندنی)» همواره قفل باقی می‌ماند.', status: 403 as const };
        }
        layer.locked = typeof body.locked === 'boolean' ? body.locked : !layer.locked;
        db.auditEvents.unshift({
          id: `aud_${Date.now()}_lyr`,
          projectId: pid,
          actorId: access.user.id,
          actorLabel: access.user.fullName,
          eventType: 'bim_updated',
          title: layer.locked ? 'قفل کردن لایه BIM' : 'باز کردن قفل لایه BIM',
          referenceLabel: layer.name,
          afterValue: layer.locked ? 'قفل‌شده (سمت سرور)' : 'قابل ویرایش',
          createdAt: now,
        });
        return { library: lib, layer };
      }

      if (body.action === 'library_save_view') {
        if (!body.savedView?.name?.trim()) {
          return { error: 'نام نمای ذخیره‌شده الزامی است.', status: 400 as const };
        }
        const sv: BimSavedView = {
          id: `sview_${Date.now().toString(36)}`,
          projectId: pid,
          name: body.savedView.name.trim().slice(0, 80),
          viewMode: body.savedView.viewMode || '3d',
          activeStorey: body.savedView.activeStorey || 'طبقه همکف',
          detailLevel: body.savedView.detailLevel || 'detail',
          hiddenLayerIds: Array.isArray(body.savedView.hiddenLayerIds) ? body.savedView.hiddenLayerIds : [],
          sectionActive: Boolean(body.savedView.sectionActive),
          sectionAxis: body.savedView.sectionAxis || 'y',
          sectionOffset: Number.isFinite(Number(body.savedView.sectionOffset)) ? Number(body.savedView.sectionOffset) : 2.2,
          createdBy: access.user.id,
          createdAt: now,
        };
        lib.savedViews.unshift(sv);
        return { library: lib, savedView: sv };
      }

      if (body.action === 'library_delete_view') {
        lib.savedViews = lib.savedViews.filter((v) => v.id !== body.savedViewId);
        return { library: lib };
      }

      return { error: 'عملیات کتابخانه نامعتبر است.', status: 400 as const };
    });

    if ('error' in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json(outcome);
  }

  /* ================= SURVEY & PROJECT COORDINATE SYSTEM ================= */
  if (
    body.action === 'coordinates_update_project_origin' ||
    body.action === 'coordinates_update_survey' ||
    body.action === 'coordinates_rollback'
  ) {
    const pid = body.projectId!;
    const isVec3 = (v: unknown): v is Vec3 =>
      Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

    const outcome = await mutateDatabase((db) => {
      if (!db.bimCoordinateSystems) db.bimCoordinateSystems = {};
      if (!db.bimCoordinateSystems[pid]) db.bimCoordinateSystems[pid] = createDefaultCoordinateSystem(pid);
      const cs = db.bimCoordinateSystems[pid];

      // Optimistic concurrency check
      if (
        typeof body.expectedRevision === 'number' &&
        body.expectedRevision !== cs.revision
      ) {
        return {
          error: `نسخه دستگاه مختصات تغییر کرده است (نسخه فعلی سرور: ${cs.revision}). لطفاً صفحه را تازه‌سازی و مجدداً بررسی کنید.`,
          status: 409 as const,
        };
      }

      if (body.action === 'coordinates_update_project_origin') {
        if (!isVec3(body.internalAnchor)) {
          return { error: 'مختصات نقطه مبنای داخلی معتبر نیست.', status: 400 as const };
        }
        const rot = Number(body.rotationDeg ?? 0);
        if (!Number.isFinite(rot)) {
          return { error: 'زاویه شمال پروژه معتبر نیست.', status: 400 as const };
        }
        const nextRev = cs.revision + 1;
        cs.revision = nextRev;
        cs.projectOrigin = {
          internalAnchor: [body.internalAnchor[0], body.internalAnchor[1], body.internalAnchor[2]],
          rotationDeg: rot,
          revision: nextRev,
          updatedBy: access.user.id,
          updatedAt: now,
          note: (body.note || 'تنظیم نقطه صفر پروژه').slice(0, 160),
        };
        cs.history.unshift({
          revision: nextRev,
          kind: 'project_origin',
          projectOrigin: { ...cs.projectOrigin, internalAnchor: [...cs.projectOrigin.internalAnchor] },
          surveyControl: { ...cs.surveyControl, internalAnchor: [...cs.surveyControl.internalAnchor], targetSurvey: [...cs.surveyControl.targetSurvey] },
          actorId: access.user.id,
          actorLabel: access.user.fullName,
          note: cs.projectOrigin.note || 'تنظیم نقطه صفر پروژه',
          createdAt: now,
        });
        db.auditEvents.unshift({
          id: `aud_${Date.now()}_org`,
          projectId: pid,
          actorId: access.user.id,
          actorLabel: access.user.fullName,
          eventType: 'bim_updated',
          title: 'تنظیم مبدأ پروژه BIM (بدون جابه‌جایی هندسه داخلی)',
          referenceLabel: `نسخه مختصات ${nextRev}`,
          afterValue: `Anchor=(${body.internalAnchor.join(', ')}), θ=${rot}°`,
          createdAt: now,
        });
        return { coordinateSystem: cs };
      }

      if (body.action === 'coordinates_update_survey') {
        if (!isVec3(body.internalAnchor) || !isVec3(body.targetSurvey)) {
          return { error: 'نقطه مبنای داخلی و مختصات هدف نقشه‌برداری الزامی هستند.', status: 400 as const };
        }
        const scale = Number(body.scale ?? 1);
        if (!Number.isFinite(scale) || scale <= 0) {
          return { error: 'ضریب مقیاس باید عددی مثبت باشد.', status: 400 as const };
        }
        const tol = Math.max(0.001, Number(body.toleranceMeters ?? cs.surveyControl.toleranceMeters ?? 0.02));
        let finalRotationDeg = Number(body.rotationDeg ?? 0);
        if (!Number.isFinite(finalRotationDeg)) {
          return { error: 'زاویه شبکه نقشه‌برداری معتبر نیست.', status: 400 as const };
        }

        // Optional 2-point residual validation
        if (isVec3(body.secondInternalPoint) && isVec3(body.secondSurveyPoint)) {
          const check = solveTwoPointSurveyAlignment({
            a1: body.internalAnchor,
            q1: body.targetSurvey,
            a2: body.secondInternalPoint,
            q2: body.secondSurveyPoint,
            scale,
            toleranceMeters: tol,
          });
          if (!check.valid) {
            return { error: check.error || 'خطای باقیمانده دو نقطه بیش از تلورانس مجاز است.', status: 400 as const };
          }
          finalRotationDeg = check.rotationDeg;
        }

        const nextRev = cs.revision + 1;
        cs.revision = nextRev;
        cs.surveyControl = {
          configured: true,
          internalAnchor: [body.internalAnchor[0], body.internalAnchor[1], body.internalAnchor[2]],
          targetSurvey: [body.targetSurvey[0], body.targetSurvey[1], body.targetSurvey[2]],
          scale,
          rotationDeg: finalRotationDeg,
          angleConvention: 'ccw_from_plus_z',
          horizontalCrs: (body.horizontalCrs || 'EPSG:32639').trim().slice(0, 64),
          verticalDatum: (body.verticalDatum || 'MSL_PERSIAN_GULF').trim().slice(0, 64),
          verticalStatus: body.verticalStatus || 'known',
          toleranceMeters: tol,
          sourceNote: (body.sourceNote || 'تخصیص مختصات نقشه‌برداری تاییدشده').trim().slice(0, 200),
          revision: nextRev,
          updatedBy: access.user.id,
          updatedAt: now,
        };
        cs.history.unshift({
          revision: nextRev,
          kind: 'survey_control',
          projectOrigin: { ...cs.projectOrigin, internalAnchor: [...cs.projectOrigin.internalAnchor] },
          surveyControl: { ...cs.surveyControl, internalAnchor: [...cs.surveyControl.internalAnchor], targetSurvey: [...cs.surveyControl.targetSurvey] },
          actorId: access.user.id,
          actorLabel: access.user.fullName,
          note: cs.surveyControl.sourceNote,
          createdAt: now,
        });
        db.auditEvents.unshift({
          id: `aud_${Date.now()}_srv`,
          projectId: pid,
          actorId: access.user.id,
          actorLabel: access.user.fullName,
          eventType: 'bim_updated',
          title: 'ثبت مرجع نقشه‌برداری BIM (بدون تغییر هندسه یا متره)',
          referenceLabel: `${cs.surveyControl.horizontalCrs} — نسخه ${nextRev}`,
          afterValue: `E=${body.targetSurvey[0]}, N=${body.targetSurvey[1]}, H=${body.targetSurvey[2]}, θ=${finalRotationDeg}°`,
          createdAt: now,
        });
        return { coordinateSystem: cs };
      }

      if (body.action === 'coordinates_rollback') {
        const snap = cs.history.find((h) => h.revision === body.targetRevision);
        if (!snap) {
          return { error: 'نسخه تاریخی مختصات برای بازگردانی یافت نشد.', status: 404 as const };
        }
        const nextRev = cs.revision + 1;
        cs.revision = nextRev;
        cs.projectOrigin = {
          ...snap.projectOrigin,
          internalAnchor: [...snap.projectOrigin.internalAnchor],
          revision: nextRev,
          updatedBy: access.user.id,
          updatedAt: now,
        };
        cs.surveyControl = {
          ...snap.surveyControl,
          internalAnchor: [...snap.surveyControl.internalAnchor],
          targetSurvey: [...snap.surveyControl.targetSurvey],
          revision: nextRev,
          updatedBy: access.user.id,
          updatedAt: now,
        };
        cs.history.unshift({
          revision: nextRev,
          kind: 'rollback',
          projectOrigin: { ...cs.projectOrigin, internalAnchor: [...cs.projectOrigin.internalAnchor] },
          surveyControl: { ...cs.surveyControl, internalAnchor: [...cs.surveyControl.internalAnchor], targetSurvey: [...cs.surveyControl.targetSurvey] },
          actorId: access.user.id,
          actorLabel: access.user.fullName,
          note: `بازگردانی دستگاه مختصات به نسخه ${snap.revision}`,
          createdAt: now,
        });
        db.auditEvents.unshift({
          id: `aud_${Date.now()}_rb`,
          projectId: pid,
          actorId: access.user.id,
          actorLabel: access.user.fullName,
          eventType: 'bim_updated',
          title: 'بازگردانی دستگاه مختصات پروژه',
          referenceLabel: `بازگشت به نسخه ${snap.revision} -> نسخه ${nextRev}`,
          createdAt: now,
        });
        return { coordinateSystem: cs };
      }

      return { error: 'عملیات مختصات نامعتبر است.', status: 400 as const };
    });

    if ('error' in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json(outcome);
  }

  if (body.action === 'apply_sheets_manifest') {
    if (!body.manifestJson?.trim()) {
      return NextResponse.json({ error: 'محتوای فایل sheets.json الزامی است.' }, { status: 400 });
    }
    const parsedManifest = parseSheetsManifestJson(body.manifestJson);
    if (parsedManifest.sheets.length === 0) {
      return NextResponse.json(
        {
          error: parsedManifest.warnings[0] || 'هیچ شیت معتبری در فایل sheets.json یافت نشد.',
          warnings: parsedManifest.warnings,
        },
        { status: 400 }
      );
    }

    const result = await mutateDatabase((db) => {
      const targetVer =
        db.bimVersions.find((v) => v.projectId === body.projectId && v.id === body.versionId) ||
        db.bimVersions.find((v) => v.projectId === body.projectId);
      if (!targetVer) return null;

      if (!targetVer.sheets) targetVer.sheets = getDefaultBimSheets(targetVer.modelName);
      const projectFiles = db.files.filter((f) => f.projectId === body.projectId);

      const linkedSheets: BimDrawingSheet[] = [];
      for (const item of parsedManifest.sheets) {
        const lowerFile = item.file.toLowerCase();
        const existingAttached = targetVer.sheets.find(
          (s) =>
            s.kind === 'attached' &&
            ((lowerFile && s.fileName?.toLowerCase() === lowerFile) ||
              s.code.toLowerCase() === item.code.toLowerCase())
        );
        const matchingProjectFile = lowerFile
          ? projectFiles.find((f) => f.name.toLowerCase() === lowerFile)
          : undefined;
        const matchedVer = matchingProjectFile?.versions.find(
          (v) => v.version === matchingProjectFile.currentVersion
        ) || matchingProjectFile?.versions[0];

        if (existingAttached) {
          existingAttached.code = item.code;
          existingAttached.title = item.title;
          existingAttached.discipline = item.discipline;
          if (item.scale !== '—') existingAttached.scale = item.scale;
          if (item.linkedView) existingAttached.linkedView = item.linkedView;
          if (item.notes) existingAttached.notes = item.notes;
          linkedSheets.push(existingAttached);
        } else {
          const newEntry: BimDrawingSheet = {
            id: `sht_m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            code: item.code,
            title: item.title,
            scale: item.scale,
            discipline: item.discipline,
            kind: 'attached',
            source: item.file ? detectSheetSourceByFileName(item.file) : 'attached_pdf',
            fileId: matchingProjectFile?.id,
            fileVersion: matchedVer?.version,
            fileName: item.file || undefined,
            mimeType: matchedVer?.mimeType,
            linkedView: item.linkedView,
            notes: item.notes || (!matchingProjectFile && item.file ? `در انتظار آپلود فایل ${item.file}` : undefined),
            uploadedAt: now,
          };
          targetVer.sheets.unshift(newEntry);
          linkedSheets.push(newEntry);
        }
      }

      db.auditEvents.unshift({
        id: `aud_${Date.now()}_sm`,
        projectId: body.projectId!,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'bim_updated',
        title: 'اعمال فهرست شیت‌ها از sheets.json',
        referenceLabel: `${linkedSheets.length} شیت برای ${targetVer.modelName}`,
        createdAt: now,
      });

      return { bimVersion: targetVer, linkedCount: linkedSheets.length, warnings: parsedManifest.warnings };
    });

    if (!result) return NextResponse.json({ error: 'نسخه مدل BIM یافت نشد.' }, { status: 404 });
    return NextResponse.json(result);
  }

  if (body.action === 'delete_bim_sheet') {
    if (!body.sheetId) {
      return NextResponse.json({ error: 'شناسه شیت الزامی است.' }, { status: 400 });
    }
    const updated = await mutateDatabase((db) => {
      const targetVer =
        db.bimVersions.find((v) => v.projectId === body.projectId && v.id === body.versionId) ||
        db.bimVersions.find((v) => v.projectId === body.projectId);
      if (!targetVer || !targetVer.sheets) return null;
      const idx = targetVer.sheets.findIndex((s) => s.id === body.sheetId && s.kind === 'attached');
      if (idx < 0) return null;
      targetVer.sheets.splice(idx, 1);
      return targetVer;
    });
    if (!updated) return NextResponse.json({ error: 'شیت پیوست یافت نشد.' }, { status: 404 });
    return NextResponse.json({ bimVersion: updated });
  }

  if (body.action === 'delete_bim_schedule') {
    if (!body.scheduleId) {
      return NextResponse.json({ error: 'شناسه جدول الزامی است.' }, { status: 400 });
    }
    const updated = await mutateDatabase((db) => {
      const targetVer =
        db.bimVersions.find((v) => v.projectId === body.projectId && v.id === body.versionId) ||
        db.bimVersions.find((v) => v.projectId === body.projectId);
      if (!targetVer || !targetVer.schedules) return null;
      const idx = targetVer.schedules.findIndex((s) => s.id === body.scheduleId);
      if (idx < 0) return null;
      targetVer.schedules.splice(idx, 1);
      return targetVer;
    });
    if (!updated) return NextResponse.json({ error: 'جدول یافت نشد.' }, { status: 404 });
    return NextResponse.json({ bimVersion: updated });
  }

  return NextResponse.json({ error: 'عملیات BIM نامعتبر است.' }, { status: 400 });
}
