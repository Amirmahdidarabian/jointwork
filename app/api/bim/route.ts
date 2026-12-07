import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { requireProjectAccess } from '@/lib/auth';
import { mutateDatabase, saveUploadedBuffer } from '@/lib/db';
import {
  calculateStageAwareCostEstimate,
  compareBimVersions,
  computeElementTakeoffValue,
  getDefaultBimSheets,
  parseBimSourceFile,
} from '@/lib/bim';
import type {
  BimElementQuantity,
  BimModelVersion,
  ChangeCostEstimate,
  ConstructionStage,
  DisciplineKey,
  ScheduleOfRatesCatalog,
  ScheduleOfRatesItem,
} from '@/lib/types';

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

  // XLSX parsing via ExcelJS
  const workbook = new ExcelJS.Workbook();
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  await workbook.xlsx.load(arrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    return { items: [], totalRows: 0, warnings: ['کاربرگ معتبری در فایل اکسل یافت نشد.'] };
  }

  let totalRows = 0;
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // Header row
    totalRows += 1;
    const code = String(row.getCell(1).text || '').trim();
    const description = String(row.getCell(2).text || '').trim();
    const unit = String(row.getCell(3).text || '').trim();
    const rateRaw = String(row.getCell(4).text || '').replace(/[^0-9.-]/g, '');
    const scopeRaw = String(row.getCell(5).text || 'installed_work');
    const discipline = String(row.getCell(6).text || 'معماری').trim();
    const rateNum = Number(rateRaw);

    if (!code || !description || !unit || !Number.isFinite(rateNum) || rateNum <= 0) {
      warnings.push(`ردیف ${rowNumber}: مقادیر کد، شرح، واحد یا نرخ (ریال) ناقص است.`);
      return;
    }
    items.push({
      id: `sri_${Date.now()}_${rowNumber}`,
      code,
      description,
      unit,
      rateRial: Math.round(rateNum),
      scope: normalizeScope(scopeRaw),
      discipline: discipline || 'معماری',
    });
  });

  return { items, totalRows, warnings };
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get('content-type') || '';

  // Multipart: upload IFC model OR import XLSX/CSV Schedule of Rates
  if (contentType.includes('multipart/form-data')) {
    const formData = await req.formData();
    const action = String(formData.get('action') || 'upload_ifc');
    const projectId = String(formData.get('projectId') || '');
    const file = formData.get('file');

    if (!projectId || !file || typeof file === 'string') {
      return NextResponse.json({ error: 'پروژه و فایل بارگذاری الزامی است.' }, { status: 400 });
    }

    const access = requireProjectAccess(req, projectId, 'manage_bim');
    if ('errorStatus' in access) {
      return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.length > 40 * 1024 * 1024) {
      return NextResponse.json({ error: 'حجم فایل نباید بیشتر از ۴۰ مگابایت باشد.' }, { status: 400 });
    }

    const now = new Date().toISOString();

    if (action === 'import_catalog') {
      const lower = file.name.toLowerCase();
      if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv')) {
        return NextResponse.json(
          { error: 'برای بارگذاری فهرست‌بها فقط فایل‌های XLSX یا CSV پشتیبانی می‌شوند.' },
          { status: 400 }
        );
      }

      const title = String(formData.get('title') || '').trim() || `فهرست‌بها (${file.name})`;
      const yearVersion = String(formData.get('yearVersion') || '۱۴۰۵').trim();
      const discipline = String(formData.get('discipline') || 'ابنیه و معماری').trim();

      let parsed: Awaited<ReturnType<typeof parseCatalogFile>>;
      try {
        parsed = await parseCatalogFile(file.name, buf);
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
      const storageKey = saveUploadedBuffer(`cat_${Date.now()}.${ext}`, buf);

      const catalog = await mutateDatabase((db) => {
        const bimFolder =
          db.folders.find((f) => f.projectId === projectId && f.name.includes('BIM')) ||
          db.folders.find((f) => f.projectId === projectId);
        const fileId = `fil_${Date.now()}_cat`;
        db.files.unshift({
          id: fileId,
          projectId,
          folderId: bimFolder?.id || '',
          name: file.name,
          fileType: 'XLSX',
          currentVersion: 1,
          updatedAt: now,
          versions: [
            {
              version: 1,
              fileName: file.name,
              sizeBytes: buf.length,
              mimeType: file.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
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
          sourceFileName: file.name,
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

      return NextResponse.json({ catalog }, { status: 201 });
    }

    // Action: upload_ifc / upload_bim (supports IFC, Revit, ArchiCAD)
    const lowerName = file.name.toLowerCase();
    const isSupportedBim =
      lowerName.endsWith('.ifc') ||
      lowerName.endsWith('.rvt') ||
      lowerName.endsWith('.rfa') ||
      lowerName.endsWith('.pln') ||
      lowerName.endsWith('.pla') ||
      lowerName.endsWith('.bpn') ||
      lowerName.endsWith('.bimx');

    if (!isSupportedBim) {
      return NextResponse.json(
        {
          error:
            'فرمت فایل پشتیبانی نمی‌شود. لطفاً فایل IFC (.ifc)، Revit (.rvt, .rfa) یا ArchiCAD (.pln, .pla, .bpn, .bimx) بارگذاری کنید.',
        },
        { status: 400 }
      );
    }

    const modelName = String(formData.get('modelName') || 'مدل معماری').trim().slice(0, 120);
    const discipline = String(formData.get('discipline') || 'architecture') as DisciplineKey;
    const versionNote = String(formData.get('versionNote') || 'نسخه جدید مدل BIM').trim().slice(0, 200);
    const clientElementsJson = formData.get('clientElements');
    const clientSchema = String(formData.get('schemaVersion') || '').trim().slice(0, 40);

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
          sanitizedClientElements = parsedClient.slice(0, 300).map((el, idx) => {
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
            return {
              globalId: String(el.globalId || `EL_${Date.now()}_${idx}`).slice(0, 64),
              expressId: Number.isFinite(Number(el.expressId)) ? Number(el.expressId) : idx + 1,
              name: String(el.name || `${ifcType} #${idx + 1}`).slice(0, 120),
              ifcType,
              storey: String(el.storey || 'طبقه همکف').slice(0, 60),
              quantityType: el.quantityType || calc.quantityType,
              originalUnit: el.originalUnit || calc.originalUnit,
              normalizedUnit: el.normalizedUnit || calc.normalizedUnit,
              value: Number.isFinite(Number(el.value)) && Number(el.value) >= 0 ? Number(el.value) : calc.value,
              source: el.source || 'ifc_model',
              position: pos,
              dimensions: dims,
            };
          });
        }
      } catch {
        // ignore invalid client JSON
      }
    }

    let extractedElements: BimElementQuantity[] = [];
    let schemaVersion = clientSchema || 'IFC4';
    let processingEngine: BimModelVersion['processingEngine'] = 'web_ifc';
    let sourceFormat: BimModelVersion['sourceFormat'] = 'ifc';
    let sourceSoftware: string | undefined;
    let importNotice: string | undefined;
    let sheets = getDefaultBimSheets(modelName);

    // Optional external IfcOpenShell/IfcDiff worker if configured (IFC only)
    if (lowerName.endsWith('.ifc') && process.env.IFC_WORKER_URL && process.env.IFC_WORKER_URL.trim().length > 8) {
      try {
        const workerForm = new FormData();
        workerForm.append('file', new Blob([new Uint8Array(buf)]), file.name);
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
            extractedElements = wJson.elements;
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
      const parsed = parseBimSourceFile(file.name, buf, sanitizedClientElements);
      if (parsed.error) {
        return NextResponse.json({ error: parsed.error }, { status: 400 });
      }
      extractedElements = parsed.elements;
      schemaVersion = clientSchema || parsed.schemaVersion;
      processingEngine = parsed.processingEngine;
      sourceFormat = parsed.sourceFormat;
      sourceSoftware = parsed.sourceSoftware;
      importNotice = parsed.importNotice;
      sheets = parsed.sheets;
    }

    const safeExt = lowerName.split('.').pop()?.replace(/[^a-z0-9]/g, '') || 'ifc';
    const storageKey = saveUploadedBuffer(`bim_${Date.now()}.${safeExt}`, buf);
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
          fileName: file.name,
          sizeBytes: buf.length,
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
          name: file.name,
          fileType: projectFileType,
          currentVersion: 1,
          updatedAt: now,
          versions: [
            {
              version: 1,
              fileName: file.name,
              sizeBytes: buf.length,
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
        sheets,
        fileId: projFile.id,
        fileName: file.name,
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
        referenceLabel: `${modelName} — نسخه ${nextNum} (${file.name})`,
        createdAt: now,
      });

      db.activityEvents.unshift({
        id: `act_${Date.now()}_bim`,
        projectId,
        userId: access.user.id,
        category: 'upload',
        actionLabel: `بارگذاری مدل BIM «${file.name}»`,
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

    return NextResponse.json({ bimVersion: version }, { status: 201 });
  }

  // JSON actions
  const body = (await req.json().catch(() => ({}))) as {
    action?:
      | 'manual_quantity_correction'
      | 'save_edited_version'
      | 'confirm_catalog'
      | 'add_custom_rate'
      | 'save_mapping'
      | 'calculate_cost_estimate';
    projectId?: string;
    // Save edited BIM version
    baseVersionId?: string;
    modelName?: string;
    versionNote?: string;
    elements?: BimElementQuantity[];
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
  };

  if (!body.projectId || !body.action) {
    return NextResponse.json({ error: 'پروژه و نوع عملیات BIM الزامی است.' }, { status: 400 });
  }

  const access = requireProjectAccess(req, body.projectId, 'manage_bim');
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

  if (body.action === 'save_edited_version') {
    if (!Array.isArray(body.elements) || body.elements.length === 0) {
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

    const sanitizedElements: BimElementQuantity[] = body.elements.slice(0, 300).map((el, idx) => {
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
        position: pos,
        dimensions: dims,
      };
    });

    const created = await mutateDatabase((db) => {
      const baseVer =
        db.bimVersions.find(
          (v) => v.id === body.baseVersionId && v.projectId === body.projectId
        ) || db.bimVersions.find((v) => v.projectId === body.projectId);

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
        sourceSoftware: baseVer?.sourceSoftware || 'Jointwork 3D BIM Editor',
        sheets: baseVer?.sheets || getDefaultBimSheets(modelName),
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
        detail: `${sanitizedElements.length} عنصر در ویرایشگر سه‌بعدی ذخیره شد.`,
        createdAt: now,
      });

      return newVer;
    });

    return NextResponse.json({ bimVersion: created }, { status: 201 });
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
      const unitConflict = modelUnit !== rateItem.unit.trim();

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

  return NextResponse.json({ error: 'عملیات BIM نامعتبر است.' }, { status: 400 });
}
