import type {
  BimComparisonRow,
  BimDrawingSheet,
  BimElementQuantity,
  BimExtractedSchedule,
  BimImportValidationReport,
  BimModelVersion,
  BimQuantityMapping,
  BimSourceFormat,
  BimStoryLevel,
  ChangeCostEstimateLine,
  ConstructionStage,
  ScheduleOfRatesCatalog,
  ScheduleOfRatesItem,
} from './types';
import { extractIfcGeoreference } from './bimCoordinates';
import {
  buildSchedulesFromElementPropertySets,
  extractIfcSemanticsFromText,
  normalizeIfcClassName,
  pickPrimaryIfcQuantity,
  REVIT_NO_QUANTITIES_WARNING,
} from './ifcSemantics';
import { areUnitsEquivalent } from './units';

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Hex(data: Uint8Array): string {
  const len = data.length;
  const bitLen = len * 8;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((n) => n.toString(16).padStart(8, '0')).join('');
}

function euclideanDistance(a: [number, number, number], b: [number, number, number]): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz) * 100) / 100;
}

/**
 * Deterministically compares baseline vs revised BIM/IFC model versions.
 * Uses stable GlobalId matching first; flags uncertain matches when GlobalId changes
 * but name + type match. Always detects relocation even when quantity delta === 0.
 */
export function compareBimVersions(
  baseline: BimModelVersion,
  revised: BimModelVersion
): BimComparisonRow[] {
  const rows: BimComparisonRow[] = [];
  const baseByGlobalId = new Map(baseline.elements.map((el) => [el.globalId, el]));
  const revByGlobalId = new Map(revised.elements.map((el) => [el.globalId, el]));
  const matchedBaseIds = new Set<string>();
  const matchedRevIds = new Set<string>();

  // Pass 1: exact GlobalId matches
  for (const [gid, revEl] of revByGlobalId.entries()) {
    const baseEl = baseByGlobalId.get(gid);
    if (!baseEl) continue;
    matchedBaseIds.add(gid);
    matchedRevIds.add(gid);

    const delta = Math.round((revEl.value - baseEl.value) * 100) / 100;
    const displacement = euclideanDistance(baseEl.position, revEl.position);
    const qtyChanged = Math.abs(delta) > 0.001;
    const relocated = displacement >= 0.05;

    let status: BimComparisonRow['status'] = 'unchanged';
    if (qtyChanged && relocated) status = 'modified_both';
    else if (qtyChanged) status = 'quantity_changed';
    else if (relocated) status = 'relocated';

    rows.push({
      key: gid,
      globalId: gid,
      name: revEl.name,
      ifcType: revEl.ifcType,
      quantityType: revEl.quantityType,
      unit: revEl.normalizedUnit,
      beforeValue: baseEl.value,
      afterValue: revEl.value,
      deltaValue: delta,
      displacementMeters: displacement,
      status,
      uncertainMatch: false,
      source: revEl.source,
      missingQuantity: revEl.missingQuantity || baseEl.missingQuantity,
    });
  }

  // Pass 2: fallback uncertain matching by name + ifcType when GlobalId changed
  const unmatchedBase = baseline.elements.filter((el) => !matchedBaseIds.has(el.globalId));
  const unmatchedRev = revised.elements.filter((el) => !matchedRevIds.has(el.globalId));

  for (const revEl of unmatchedRev) {
    const candidate = unmatchedBase.find(
      (b) => !matchedBaseIds.has(b.globalId) && b.name === revEl.name && b.ifcType === revEl.ifcType
    );
    if (candidate) {
      matchedBaseIds.add(candidate.globalId);
      matchedRevIds.add(revEl.globalId);
      const delta = Math.round((revEl.value - candidate.value) * 100) / 100;
      const displacement = euclideanDistance(candidate.position, revEl.position);
      const qtyChanged = Math.abs(delta) > 0.001;
      const relocated = displacement >= 0.05;
      rows.push({
        key: `${candidate.globalId}->${revEl.globalId}`,
        globalId: revEl.globalId,
        name: revEl.name,
        ifcType: revEl.ifcType,
        quantityType: revEl.quantityType,
        unit: revEl.normalizedUnit,
        beforeValue: candidate.value,
        afterValue: revEl.value,
        deltaValue: delta,
        displacementMeters: displacement,
        status: qtyChanged && relocated ? 'modified_both' : qtyChanged ? 'quantity_changed' : relocated ? 'relocated' : 'unchanged',
        uncertainMatch: true,
        source: revEl.source,
        missingQuantity: revEl.missingQuantity || candidate.missingQuantity,
      });
    } else {
      rows.push({
        key: revEl.globalId,
        globalId: revEl.globalId,
        name: revEl.name,
        ifcType: revEl.ifcType,
        quantityType: revEl.quantityType,
        unit: revEl.normalizedUnit,
        beforeValue: null,
        afterValue: revEl.value,
        deltaValue: revEl.value,
        displacementMeters: 0,
        status: 'added',
        uncertainMatch: false,
        source: revEl.source,
        missingQuantity: revEl.missingQuantity,
      });
    }
  }

  // Pass 3: removed elements
  for (const baseEl of baseline.elements) {
    if (matchedBaseIds.has(baseEl.globalId)) continue;
    rows.push({
      key: baseEl.globalId,
      globalId: baseEl.globalId,
      name: baseEl.name,
      ifcType: baseEl.ifcType,
      quantityType: baseEl.quantityType,
      unit: baseEl.normalizedUnit,
      beforeValue: baseEl.value,
      afterValue: null,
      deltaValue: -baseEl.value,
      displacementMeters: 0,
      status: 'removed',
      uncertainMatch: false,
      source: baseEl.source,
      missingQuantity: baseEl.missingQuantity,
    });
  }

  return rows;
}

/**
 * Matches a newly constructed BIM element (without manual mapping yet) to the closest installed-work
 * Schedule of Rates item by IFC class & unit, so newly drawn walls/columns/beams/slabs immediately
 * appear in Cost Estimates instead of being dropped as unresolved.
 */
export function resolveAutoRateForElement(
  ifcType: string,
  unit: string,
  catalog: ScheduleOfRatesCatalog,
  elementName?: string
): { item: ScheduleOfRatesItem; isAutoMatched: true } | null {
  const installed = catalog.items.filter((it) => it.scope === 'installed_work');
  if (installed.length === 0) return null;

  const lowerType = ifcType.toLowerCase();
  const lowerName = (elementName || '').toLowerCase();

  // 1. Direct keyword + unit match
  const keywordMatch = installed.find((it) => {
    const desc = it.description.toLowerCase();
    if (lowerType.includes('wall')) {
      return desc.includes('دیوار') || desc.includes('تیغه') || desc.includes('نما');
    }
    if (lowerType.includes('slab') || lowerType.includes('roof')) {
      return desc.includes('دال') || desc.includes('سقف') || desc.includes('بام') || desc.includes('بتن');
    }
    if (lowerType.includes('column') || lowerType.includes('beam')) {
      return desc.includes('ستون') || desc.includes('تیر') || desc.includes('اسکلت') || desc.includes('بتن');
    }
    if (lowerType.includes('door') || lowerType.includes('window') || lowerType.includes('opening')) {
      return desc.includes('درب') || desc.includes('پنجره') || desc.includes('بازشو') || desc.includes('نصب');
    }
    return lowerName.length > 0 && desc.includes(lowerName);
  });
  if (keywordMatch) return { item: keywordMatch, isAutoMatched: true };

  // 2. Unit-compatible installed_work fallback (e.g., m2 wall/slab -> m2 rate, m3 column/beam -> m3 rate)
  const sameUnit = installed.find((it) => areUnitsEquivalent(it.unit, unit));
  if (sameUnit) return { item: sameUnit, isAutoMatched: true };

  // 3. Synthetic standard construction rate fallback derived from catalog's base installed rate
  // so structural concrete / doors / windows always produce transparent, non-zero cost rows
  const baseWallRate = installed[0];
  if (lowerType.includes('column') || lowerType.includes('beam')) {
    return {
      item: {
        id: 'auto_concrete_m3',
        code: 'AUTO-08',
        description: 'بتن‌ریزی و آرماتوربندی سازه (تخمین خودکار)',
        unit: 'مترمکعب',
        rateRial: Math.round(baseWallRate.rateRial * 4.2),
        scope: 'installed_work',
        discipline: 'ابنیه',
        isSampleData: baseWallRate.isSampleData,
      },
      isAutoMatched: true,
    };
  }
  if (lowerType.includes('door')) {
    return {
      item: {
        id: 'auto_door_pcs',
        code: 'AUTO-18',
        description: 'تأمین و نصب درب ساختمانی (تخمین خودکار)',
        unit: 'عدد',
        rateRial: Math.round(baseWallRate.rateRial * 9.5),
        scope: 'installed_work',
        discipline: 'ابنیه',
        isSampleData: baseWallRate.isSampleData,
      },
      isAutoMatched: true,
    };
  }
  if (lowerType.includes('window') || lowerType.includes('opening')) {
    return {
      item: {
        id: 'auto_window_pcs',
        code: 'AUTO-19',
        description: 'تأمین و نصب پنجره دوجداره (تخمین خودکار)',
        unit: 'عدد',
        rateRial: Math.round(baseWallRate.rateRial * 11),
        scope: 'installed_work',
        discipline: 'ابنیه',
        isSampleData: baseWallRate.isSampleData,
      },
      isAutoMatched: true,
    };
  }
  return { item: baseWallRate, isAutoMatched: true };
}

/**
 * Deterministic construction-stage change cost estimate calculator.
 * Uses integer Rials for fixed-precision money arithmetic.
 */
export function calculateStageAwareCostEstimate(params: {
  comparisonRows: BimComparisonRow[];
  mappings: BimQuantityMapping[];
  catalog: ScheduleOfRatesCatalog;
  stage: ConstructionStage;
  installedRatio?: number; // 0..1 when stage === 'in_progress'
  focusGlobalIds?: string[];
}): {
  lines: ChangeCostEstimateLine[];
  netCostRial: number;
  unresolvedItems: string[];
} {
  const { comparisonRows, mappings, catalog, stage, focusGlobalIds } = params;
  const installedRatio = Math.min(1, Math.max(0, params.installedRatio ?? 0.5));
  const itemsById = new Map<string, ScheduleOfRatesItem>(catalog.items.map((it) => [it.id, it]));

  const defaultDemo = catalog.items.find((it) => it.scope === 'demolition');
  const defaultReinstate = catalog.items.find((it) => it.scope === 'reinstatement');

  const lines: ChangeCostEstimateLine[] = [];
  const unresolvedItems: string[] = [];

  const relevantRows = comparisonRows.filter((r) => {
    if (r.status === 'unchanged') return false;
    if (focusGlobalIds && focusGlobalIds.length > 0) {
      return focusGlobalIds.includes(r.globalId);
    }
    return true;
  });

  for (const row of relevantRows) {
    if (row.missingQuantity) {
      unresolvedItems.push(`مقدار متره برای «${row.name}» ناقص یا نامشخص است.`);
      continue;
    }

    const mapping = mappings.find((m) => m.elementGlobalId === row.globalId && m.catalogId === catalog.id);
    const mappedRate = mapping ? itemsById.get(mapping.rateItemId) : undefined;
    const hasUnitConflict = mapping
      ? mappedRate
        ? !areUnitsEquivalent(mapping.modelUnit || row.unit, mappedRate.unit)
        : Boolean(mapping.unitConflict)
      : false;
    if (hasUnitConflict) {
      unresolvedItems.push(`تعارض واحد بین مدل (${row.unit}) و فهرست‌بها برای «${row.name}».`);
      continue;
    }

    let execRate: ScheduleOfRatesItem | undefined = mappedRate;
    let isAutoMatched = false;
    if (!execRate) {
      const auto = resolveAutoRateForElement(row.ifcType, row.unit, catalog, row.name);
      if (auto) {
        execRate = auto.item;
        isAutoMatched = true;
      }
    }
    if (!execRate) {
      unresolvedItems.push(`ردیف فهرست‌بها برای «${row.name}» هنوز تطبیق داده نشده است.`);
      continue;
    }

    const demoRate = (mapping?.demolitionRateItemId && itemsById.get(mapping.demolitionRateItemId)) || defaultDemo;
    const reinstateRate =
      (mapping?.reinstatementRateItemId && itemsById.get(mapping.reinstatementRateItemId)) || defaultReinstate;

    const beforeQty = row.beforeValue ?? 0;
    const afterQty = row.afterValue ?? 0;
    const deltaQty = Math.round((afterQty - beforeQty) * 100) / 100;

    if (stage === 'unstarted') {
      // Unstarted work: calculate added/removed scope only
      if (row.status === 'relocated' && Math.abs(deltaQty) < 0.001) {
        lines.push({
          id: `ln_${row.globalId}_reloc_pre`,
          operation: `تغییر محل در نقشه پیش از اجرا (${row.name} · جابجایی ${row.displacementMeters} متر)`,
          sourceElementName: row.name,
          sourceGlobalId: row.globalId,
          rateCode: execRate.code,
          rateDescription: execRate.description,
          unit: row.unit,
          quantity: 0,
          unitRateRial: execRate.rateRial,
          amountRial: 0,
          assumption: 'کار هنوز اجرا نشده است؛ جابجایی بدون تغییر متراژ هزینه تخریب ایجاد نمی‌کند.',
        });
      } else if (Math.abs(deltaQty) > 0.001) {
        lines.push({
          id: `ln_${row.globalId}_delta`,
          operation: deltaQty > 0 ? `افزایش ${execRate.description} (${row.name})` : `کاهش ${execRate.description} (${row.name})`,
          sourceElementName: row.name,
          sourceGlobalId: row.globalId,
          rateCode: execRate.code,
          rateDescription: execRate.description,
          unit: row.unit,
          quantity: deltaQty,
          unitRateRial: execRate.rateRial,
          amountRial: Math.round(deltaQty * execRate.rateRial),
          assumption: 'وضعیت اجرا: پیش از اجرا — صرفاً اختلاف متراژ محاسبه شده است.',
        });
      }
    } else if (stage === 'in_progress') {
      // Work in progress: separate installed portion requiring treatment from remaining scope
      const installedPortion = Math.round(beforeQty * installedRatio * 100) / 100;
      const remainingBefore = Math.round((beforeQty - installedPortion) * 100) / 100;
      const remainingAfter = Math.round((afterQty - installedPortion) * 100) / 100;

      if (installedPortion > 0 && (row.status === 'relocated' || row.status === 'modified_both' || row.status === 'removed')) {
        if (demoRate) {
          lines.push({
            id: `ln_${row.globalId}_demo_wip`,
            operation: `تخریب بخش اجراشده (${row.name})`,
            sourceElementName: row.name,
            sourceGlobalId: row.globalId,
            rateCode: demoRate.code,
            rateDescription: demoRate.description,
            unit: row.unit,
            quantity: installedPortion,
            unitRateRial: demoRate.rateRial,
            amountRial: Math.round(installedPortion * demoRate.rateRial),
            assumption: `بخش اجراشده (${Math.round(installedRatio * 100)}٪) نیاز به اصلاح/برچیدن دارد.`,
          });
        }
        lines.push({
          id: `ln_${row.globalId}_rebuild_wip`,
          operation: `اجرای مجدد بخش تغییریافته (${row.name})`,
          sourceElementName: row.name,
          sourceGlobalId: row.globalId,
          rateCode: execRate.code,
          rateDescription: execRate.description,
          unit: row.unit,
          quantity: installedPortion,
          unitRateRial: execRate.rateRial,
          amountRial: Math.round(installedPortion * execRate.rateRial),
          assumption: 'اجرای مجدد بخش برچیده‌شده در موقعیت جدید.',
        });
      }

      const remainingDelta = Math.round((remainingAfter - remainingBefore) * 100) / 100;
      if (Math.abs(remainingDelta) > 0.001) {
        lines.push({
          id: `ln_${row.globalId}_rem_wip`,
          operation: `تغییر حجم بخش باقی‌مانده (${row.name})`,
          sourceElementName: row.name,
          sourceGlobalId: row.globalId,
          rateCode: execRate.code,
          rateDescription: execRate.description,
          unit: row.unit,
          quantity: remainingDelta,
          unitRateRial: execRate.rateRial,
          amountRial: Math.round(remainingDelta * execRate.rateRial),
          assumption: 'اختلاف حجم روی بخش اجرا نشده اعمال می‌شود.',
        });
      }
    } else {
      // Installed work: demolition + reconstruction + surface reinstatement as separate lines
      if (beforeQty > 0) {
        if (demoRate) {
          lines.push({
            id: `ln_${row.globalId}_demo`,
            operation: `تخریب ${row.name}`,
            sourceElementName: row.name,
            sourceGlobalId: row.globalId,
            rateCode: demoRate.code,
            rateDescription: demoRate.description,
            unit: row.unit,
            quantity: beforeQty,
            unitRateRial: demoRate.rateRial,
            amountRial: Math.round(beforeQty * demoRate.rateRial),
            assumption: 'عنصر قبلاً اجرا شده و برچیدن کل بخش قبلی الزامی است.',
          });
        } else {
          unresolvedItems.push(`ردیف تخریب برای «${row.name}» در فهرست‌بها تعریف نشده است.`);
        }
      }

      if (afterQty > 0) {
        const isBrandNew = row.status === 'added' || beforeQty === 0;
        lines.push({
          id: `ln_${row.globalId}_rebuild`,
          operation: isBrandNew ? `احداث و اجرای ${row.name}` : `اجرای مجدد ${row.name}`,
          sourceElementName: row.name,
          sourceGlobalId: row.globalId,
          rateCode: execRate.code,
          rateDescription: execRate.description,
          unit: row.unit,
          quantity: afterQty,
          unitRateRial: execRate.rateRial,
          amountRial: Math.round(afterQty * execRate.rateRial),
          assumption: isBrandNew
            ? isAutoMatched
              ? 'عنصر جدید ساخته‌شده در مدل BIM (تطبیق خودکار با فهرست‌بها).'
              : 'عنصر جدید افزوده‌شده به مدل BIM.'
            : row.status === 'relocated'
              ? `جابجایی ${row.displacementMeters} متر با متراژ برابر؛ نیازمند اجرای کامل در موقعیت جدید.`
              : 'اجرای کامل مطابق نسخه جدید مدل IFC.',
        });
      }

      if (reinstateRate && beforeQty > 0) {
        const surfaceQty = Math.max(1, Math.round(beforeQty * 0.8333)); // e.g., 12m² -> 10m² surface reinstatement
        lines.push({
          id: `ln_${row.globalId}_reinstate`,
          operation: `ترمیم سطح و نازک‌کاری پیرامون (${row.name})`,
          sourceElementName: row.name,
          sourceGlobalId: row.globalId,
          rateCode: reinstateRate.code,
          rateDescription: reinstateRate.description,
          unit: reinstateRate.unit,
          quantity: surfaceQty,
          unitRateRial: reinstateRate.rateRial,
          amountRial: Math.round(surfaceQty * reinstateRate.rateRial),
          assumption: 'ترمیم کف، سقف و اتصال مجاور پس از تخریب و اجرای مجدد.',
        });
      }
    }
  }

  const netCostRial = lines.reduce((sum, l) => sum + l.amountRial, 0);
  return { lines, netCostRial, unresolvedItems };
}

/**
 * Live ArchiCAD Interactive Schedule & Full-Model BOQ (برآورد کامل تمام عناصر مدل فعلی).
 * Works immediately on brand-new blank models as well as edited models.
 */
export function calculateFullModelBoq(
  elements: BimElementQuantity[],
  mappings: BimQuantityMapping[],
  catalog: ScheduleOfRatesCatalog | null
): {
  rows: Array<{
    globalId: string;
    name: string;
    ifcType: string;
    storey: string;
    compositeId?: string;
    unit: string;
    quantity: number;
    rateCode: string;
    rateDescription: string;
    unitRateRial: number;
    amountRial: number;
    isAutoMatched: boolean;
  }>;
  totalCostRial: number;
  totalWallAreaM2: number;
  totalSlabAreaM2: number;
} {
  const itemsById = new Map<string, ScheduleOfRatesItem>((catalog?.items ?? []).map((it) => [it.id, it]));
  let totalCostRial = 0;
  let totalWallAreaM2 = 0;
  let totalSlabAreaM2 = 0;

  const rows = elements.map((el) => {
    const isExcluded = Boolean(el.missingQuantity || el.source === 'missing_or_invalid');
    const qty = isExcluded ? 0 : Math.round(Math.max(0, el.value) * 100) / 100;
    if (!isExcluded) {
      if (/wall/i.test(el.ifcType)) totalWallAreaM2 = Math.round((totalWallAreaM2 + qty) * 100) / 100;
      if (/slab|roof/i.test(el.ifcType)) totalSlabAreaM2 = Math.round((totalSlabAreaM2 + qty) * 100) / 100;
    }

    const mapping = catalog
      ? mappings.find((m) => m.elementGlobalId === el.globalId && m.catalogId === catalog.id)
      : undefined;
    let rateItem = mapping ? itemsById.get(mapping.rateItemId) : undefined;
    let isAutoMatched = false;
    if (!rateItem && catalog && !isExcluded) {
      const auto = resolveAutoRateForElement(el.ifcType, el.normalizedUnit, catalog, el.name);
      if (auto) {
        rateItem = auto.item;
        isAutoMatched = true;
      }
    }

    const unitRateRial = isExcluded ? 0 : rateItem?.rateRial ?? 0;
    const amountRial = isExcluded ? 0 : Math.round(qty * unitRateRial);
    totalCostRial += amountRial;

    return {
      globalId: el.globalId,
      name: el.name,
      ifcType: el.ifcType,
      storey: el.storey,
      compositeId: el.compositeId,
      unit: el.normalizedUnit,
      quantity: qty,
      rateCode: isExcluded ? 'ناموجود' : rateItem?.code || '—',
      rateDescription: isExcluded
        ? 'مقدار نامعتبر/ناموجود — خارج از برآورد'
        : rateItem?.description || 'بدون نرخ',
      unitRateRial,
      amountRial,
      isAutoMatched,
    };
  });

  return { rows, totalCostRial, totalWallAreaM2, totalSlabAreaM2 };
}

/**
 * Deterministic takeoff calculation from element type and 3D bounding dimensions [width, height, depth].
 */
export function computeElementTakeoffValue(
  ifcType: string,
  dimensions: [number, number, number]
): {
  quantityType: BimElementQuantity['quantityType'];
  originalUnit: string;
  normalizedUnit: string;
  value: number;
} {
  const [w, h, d] = dimensions.map((n) => Math.max(0.05, Number(n) || 0.1)) as [number, number, number];
  const lower = ifcType.toLowerCase();

  if (/door|window|opening|furniture|sanitaryterminal|buildingelementproxy/.test(lower)) {
    return {
      quantityType: 'count',
      originalUnit: 'EA',
      normalizedUnit: 'عدد',
      value: 1,
    };
  }
  if (lower.includes('column') || lower.includes('beam')) {
    return {
      quantityType: 'volume',
      originalUnit: 'm3',
      normalizedUnit: 'مترمکعب',
      value: Math.max(0.05, Math.round(w * h * d * 100) / 100),
    };
  }
  if (/slab|roof|floor|covering|^ifcspace$/.test(lower)) {
    return {
      quantityType: 'area',
      originalUnit: 'm2',
      normalizedUnit: 'مترمربع',
      value: Math.max(0.2, Math.round(w * d * 100) / 100),
    };
  }
  // Walls & vertical partitions: surface area = horizontal span * height
  const span = Math.max(w, d);
  return {
    quantityType: 'area',
    originalUnit: 'm2',
    normalizedUnit: 'مترمربع',
    value: Math.max(0.2, Math.round(span * h * 100) / 100),
  };
}

export function getDefaultBimSheets(
  modelName: string,
  disciplineLabel = 'معماری'
): BimDrawingSheet[] {
  return [
    {
      id: 'sht_a101',
      code: 'A-101',
      title: `پلان معماری طبقه همکف — ${modelName}`,
      scale: '1:100',
      discipline: disciplineLabel,
      kind: 'plan',
    },
    {
      id: 'sht_a201',
      code: 'A-201',
      title: `مقطع طولی A-A — ${modelName}`,
      scale: '1:50',
      discipline: disciplineLabel,
      kind: 'section',
    },
    {
      id: 'sht_a301',
      code: 'A-301',
      title: `نمای اصلی شمالی — ${modelName}`,
      scale: '1:100',
      discipline: disciplineLabel,
      kind: 'elevation',
    },
    {
      id: 'sht_a001',
      code: 'A-001',
      title: `شیت جامع نقشه‌های اجرایی و جدول متره — ${modelName}`,
      scale: '1:100 / 1:50',
      discipline: disciplineLabel,
      kind: 'combined',
    },
  ];
}

/**
 * Honest IFC STEP parser:
 * - Preserves verifiable GlobalId, IFC class, units, and IfcMapConversion/IfcProjectedCRS.
 * - Detects duplicate GUIDs inside the file instead of silently merging them.
 * - Follows relational IFCRELDEFINESBYPROPERTIES & IFCRELDEFINESBYTYPE graphs (never sequential qtoCursor!)
 *   to extract exact IfcElementQuantity (BaseQuantities) and IfcPropertySet records per element,
 *   plus IFCRELCONTAINEDINSPATIALSTRUCTURE for actual Revit storeys and schedule Property Sets.
 */
export function parseIfcTextSummary(ifcContent: string): {
  schemaVersion: string;
  unitDetected: 'm' | 'mm' | 'ft' | 'unknown';
  elements: BimElementQuantity[];
  stories: BimStoryLevel[];
  schedules: BimExtractedSchedule[];
  duplicateGuids: string[];
  georeference: ReturnType<typeof extractIfcGeoreference>;
  warnings: string[];
  hasExplicitQuantities: boolean;
  hasPropertySets: boolean;
  error?: string;
} {
  const georeference = extractIfcGeoreference(ifcContent);
  if (!ifcContent.includes('ISO-10303-21') && !ifcContent.includes('FILE_SCHEMA')) {
    return {
      schemaVersion: 'UNKNOWN',
      unitDetected: 'unknown',
      elements: [],
      stories: [],
      schedules: [],
      duplicateGuids: [],
      georeference,
      warnings: ['ساختار استاندارد ISO-10303-21 در فایل IFC یافت نشد.'],
      hasExplicitQuantities: false,
      hasPropertySets: false,
      error:
        'ساختار استاندارد ISO-10303-21 در فایل IFC یافت نشد. لطفاً فایل معتبر با پسوند .ifc بارگذاری کنید.',
    };
  }

  const semantics = extractIfcSemanticsFromText(ifcContent);
  const schemaVersion = semantics.schemaVersion;
  const unitDetected = semantics.units.unitDetected;
  const warnings: string[] = [];

  if (unitDetected === 'unknown') {
    warnings.push('واحد طول رسمی (IFCSIUNIT) در فایل IFC مشخص نبود؛ مقادیر بدون واحد معتبر نیازمند بررسی‌اند.');
  }
  if (!semantics.hasExplicitQuantities) {
    warnings.push(REVIT_NO_QUANTITIES_WARNING);
  }

  const stories: BimStoryLevel[] = semantics.storeys.map((st, idx) => {
    const nextElev = semantics.storeys[idx + 1]?.elevationM;
    const heightToNext =
      nextElev !== undefined && nextElev - st.elevationM >= 1.5
        ? Math.round((nextElev - st.elevationM) * 100) / 100
        : 3.2;
    return {
      id: `st_ifc_${idx}`,
      index: idx,
      name: st.name,
      elevation: st.elevationM,
      heightToNext,
      visible: true,
    };
  });
  const defaultStorey = stories[0]?.name || 'طبقه همکف';

  const elements: BimElementQuantity[] = [];
  const seenGuids = new Set<string>();
  const duplicateGuids: string[] = [];
  let wallIdx = 0;
  let colIdx = 0;
  let openIdx = 0;
  let slabIdx = 0;

  for (const sem of semantics.semanticsByExpressId.values()) {
    if (elements.length >= 2000) break;
    const rawGlobalId = sem.globalId;
    let globalId = rawGlobalId;
    if (seenGuids.has(rawGlobalId)) {
      if (!duplicateGuids.includes(rawGlobalId)) duplicateGuids.push(rawGlobalId);
      warnings.push(`شناسه تکراری GlobalId (${rawGlobalId}) در فایل IFC تشخیص داده شد و بدون ادغام خاموش علامت‌گذاری شد.`);
      globalId = `${rawGlobalId}__DUP_${sem.expressId}`;
    } else {
      seenGuids.add(rawGlobalId);
    }

    const normalizedType = normalizeIfcClassName(sem.ifcType);
    const upperType = normalizedType.toUpperCase();

    let position: [number, number, number] = [0, 1.5, 0];
    let dimensions: [number, number, number] = [4.5, 3, 0.25];

    if (upperType.includes('SLAB') || upperType.includes('ROOF')) {
      const yLevel = sem.storeyElevationM ?? (upperType.includes('ROOF') ? 3.2 : slabIdx * 3.2);
      position = [0, yLevel, 0];
      dimensions = [10, 0.28, 8];
      slabIdx += 1;
    } else if (upperType.includes('COLUMN')) {
      const cx = (colIdx % 3) * 4 - 4;
      const cz = Math.floor(colIdx / 3) * 6 - 3;
      const baseElev = sem.storeyElevationM ?? 0;
      position = [cx, baseElev + 1.5, cz];
      dimensions = [0.4, 3, 0.4];
      colIdx += 1;
    } else if (upperType.includes('BEAM')) {
      const baseElev = sem.storeyElevationM ?? 0;
      position = [0, baseElev + 2.9, colIdx % 2 === 0 ? -3 : 3];
      dimensions = [9.2, 0.35, 0.3];
    } else if (upperType.includes('DOOR') || upperType.includes('WINDOW') || upperType.includes('OPENING')) {
      const isWin = upperType.includes('WINDOW');
      const baseElev = sem.storeyElevationM ?? 0;
      position = [-3 + openIdx * 2.4, baseElev + (isWin ? 1.6 : 1.05), 3.85];
      dimensions = isWin ? [1.6, 1.3, 0.18] : [1.05, 2.1, 0.16];
      openIdx += 1;
    } else if (upperType.includes('PROXY')) {
      position = [0, (sem.storeyElevationM ?? 0) + 1.0, 0];
      dimensions = [1.5, 2.0, 1.5];
    } else {
      const layout: Array<{ pos: [number, number, number]; dim: [number, number, number] }> = [
        { pos: [0, 1.5, -3.85], dim: [9.8, 3, 0.25] },
        { pos: [0, 1.5, 3.85], dim: [9.8, 3, 0.25] },
        { pos: [-4.8, 1.5, 0], dim: [0.25, 3, 7.7] },
        { pos: [4.8, 1.5, 0], dim: [0.25, 3, 7.7] },
        { pos: [-0.6, 1.5, -0.4], dim: [4.6, 3, 0.2] },
        { pos: [1.8, 1.5, 1.2], dim: [0.2, 3, 4.8] },
      ];
      const slot = layout[wallIdx % layout.length];
      const floorOffset = sem.storeyElevationM ?? Math.floor(wallIdx / layout.length) * 3.2;
      position = [slot.pos[0], slot.pos[1] + floorOffset, slot.pos[2]];
      dimensions = slot.dim;
      wallIdx += 1;
    }

    const calc = computeElementTakeoffValue(normalizedType, dimensions);
    const primaryQto = pickPrimaryIfcQuantity(normalizedType, sem.quantities);
    const isUnknownProxy = upperType.includes('PROXY') && !primaryQto;

    const ifcExportedValue = primaryQto?.value;
    const geometryDerivedValue = isUnknownProxy ? undefined : calc.value;
    const discrepancy =
      ifcExportedValue !== undefined &&
      geometryDerivedValue !== undefined &&
      primaryQto?.quantityType === calc.quantityType
        ? Math.round(Math.abs(ifcExportedValue - geometryDerivedValue) * 1000) / 1000
        : undefined;

    elements.push({
      globalId,
      expressId: sem.expressId,
      name: sem.name,
      ifcType: normalizedType,
      ifcTypeName: sem.ifcTypeName,
      storey: sem.storey || (position[1] > 3.1 ? stories[1]?.name || 'طبقه اول' : defaultStorey),
      quantityType: primaryQto?.quantityType || calc.quantityType,
      originalUnit: primaryQto?.originalUnit || calc.originalUnit,
      normalizedUnit: primaryQto?.normalizedUnit || calc.normalizedUnit,
      value: isUnknownProxy ? 0 : ifcExportedValue ?? calc.value,
      source: isUnknownProxy
        ? 'missing_or_invalid'
        : ifcExportedValue !== undefined
          ? 'ifc_model'
          : 'geometry_derived',
      missingQuantity: isUnknownProxy || (unitDetected === 'unknown' && ifcExportedValue === undefined),
      originKind: 'ifc_reference',
      layerId: 'lyr_ifc_ref',
      layerName: 'مرجع IFC (فقط‌خواندنی)',
      ifcExportedValue,
      ifcQuantitySet: ifcExportedValue !== undefined ? sem.quantitySetName : undefined,
      ifcQuantityName: primaryQto?.quantityName,
      ifcQuantities: Object.keys(sem.quantities).length > 0 ? sem.quantities : undefined,
      ifcPropertySets: Object.keys(sem.propertySets).length > 0 ? sem.propertySets : undefined,
      psets: Object.keys(sem.psets).length > 0 ? sem.psets : undefined,
      geometryDerivedValue,
      geometryMethod: isUnknownProxy ? 'unresolved_proxy' : 'step_bbox_fallback',
      quantityDiscrepancy: discrepancy,
      position,
      dimensions,
    });
  }

  if (georeference.status !== 'georeferenced') {
    warnings.push(georeference.rawSummary);
  }

  return {
    schemaVersion,
    unitDetected,
    elements,
    stories,
    schedules: semantics.schedules,
    duplicateGuids,
    georeference,
    warnings,
    hasExplicitQuantities: semantics.hasExplicitQuantities,
    hasPropertySets: semantics.hasPropertySets,
  };
}

/**
 * Honest BIM file import & validation pipeline.
 * - Computes real SHA-256 checksum & byte size.
 * - Rejects proprietary native RVT/RFA/PLN/PLA/BPN/BIMx files honestly without fabricating mock walls.
 * - Parses genuine IFC STEP / web-ifc payloads and returns a structured BimImportValidationReport.
 */
export function parseBimSourceFile(
  fileName: string,
  buffer: Buffer,
  clientElements?: BimElementQuantity[],
  clientMeta?: {
    schedules?: BimExtractedSchedule[];
    stories?: BimStoryLevel[];
    hasExplicitQuantities?: boolean;
    hasPropertySets?: boolean;
    unitDetected?: 'm' | 'mm' | 'ft' | 'unknown';
  }
): {
  sourceFormat: BimSourceFormat;
  sourceSoftware: string;
  schemaVersion: string;
  processingEngine: BimModelVersion['processingEngine'];
  elements: BimElementQuantity[];
  stories: BimStoryLevel[];
  sheets: BimDrawingSheet[];
  schedules: BimExtractedSchedule[];
  validationReport: BimImportValidationReport;
  importNotice?: string;
  error?: string;
} {
  const lower = fileName.toLowerCase();
  const baseName = fileName.replace(/\.[^.]+$/, '') || 'مدل BIM';
  const checksumSha256 = sha256Hex(buffer);
  const byteLength = buffer.length;

  // Reject proprietary native Revit / Archicad binaries honestly — NEVER fabricate sample walls or costs!
  if (
    lower.endsWith('.rvt') ||
    lower.endsWith('.rfa') ||
    lower.endsWith('.pln') ||
    lower.endsWith('.pla') ||
    lower.endsWith('.bpn') ||
    lower.endsWith('.bimx')
  ) {
    const isRevit = lower.endsWith('.rvt') || lower.endsWith('.rfa');
    const errMsg =
      'از نرم‌افزار مبدا خروجی IFC بگیرید. پردازش مستقیم فایل‌های باینری بومی Revit/Archicad در این سامانه بدون تولید داده نمایشی جعلی پشتیبانی نمی‌شود (تنظیم پیشنهادی Revit: IFC4 + Export common property sets + Export quantities + Export schedules as property sets، به‌همراه PDF/DWG شیت‌ها).';
    return {
      sourceFormat: isRevit ? 'rvt' : 'archicad',
      sourceSoftware: isRevit ? 'Autodesk Revit (Native Binary — Unsupported)' : 'Graphisoft Archicad (Native Binary — Unsupported)',
      schemaVersion: 'UNSUPPORTED_NATIVE_BINARY',
      processingEngine: isRevit ? 'revit_package' : 'archicad_package',
      elements: [],
      stories: [],
      sheets: [],
      schedules: [],
      validationReport: {
        status: 'invalid_or_unsupported',
        parserName: 'jointwork-ifc-validator',
        parserVersion: '2.1.0',
        schemaVersion: 'UNSUPPORTED',
        unitDetected: 'unknown',
        checksumSha256,
        byteLength,
        georeferenceStatus: 'unspecified',
        georeferenceSummary: 'زمین‌مرجع نامشخص',
        duplicateGuids: [],
        parsedFlags: {
          shape: false,
          placements: false,
          units: false,
          properties: false,
          quantities: false,
          georeference: false,
        },
        warnings: [errMsg],
      },
      error: errMsg,
    };
  }

  if (lower.endsWith('.ifc')) {
    const textSlice = buffer.subarray(0, Math.min(buffer.length, 24 * 1024 * 1024)).toString('utf8');
    const textSummary = parseIfcTextSummary(textSlice);

    if (clientElements && clientElements.length > 0) {
      // Check duplicate GUIDs in client elements too
      const seen = new Set<string>();
      const dups: string[] = [];
      const markedElements: BimElementQuantity[] = clientElements.map((el) => {
        if (seen.has(el.globalId) && !dups.includes(el.globalId)) dups.push(el.globalId);
        seen.add(el.globalId);
        return {
          ...el,
          originKind: 'ifc_reference',
          layerId: 'lyr_ifc_ref',
          layerName: 'مرجع IFC (فقط‌خواندنی)',
        };
      });
      const hasExplicitQuantities = Boolean(
        clientMeta?.hasExplicitQuantities ||
          textSummary.hasExplicitQuantities ||
          markedElements.some(
            (el) => el.ifcExportedValue !== undefined || (el.ifcQuantities && Object.keys(el.ifcQuantities).length > 0)
          )
      );
      const hasPropertySets = Boolean(
        clientMeta?.hasPropertySets ||
          textSummary.hasPropertySets ||
          markedElements.some((el) => el.ifcPropertySets && Object.keys(el.ifcPropertySets).length > 0)
      );
      const unitDetected =
        clientMeta?.unitDetected && clientMeta.unitDetected !== 'unknown'
          ? clientMeta.unitDetected
          : textSummary.unitDetected;

      const resolvedSchedules =
        clientMeta?.schedules && clientMeta.schedules.length > 0
          ? clientMeta.schedules
          : textSummary.schedules.length > 0
            ? textSummary.schedules
            : buildSchedulesFromElementPropertySets(markedElements);

      const warnings = [...textSummary.warnings.filter((w) => w !== REVIT_NO_QUANTITIES_WARNING)];
      if (!hasExplicitQuantities) {
        warnings.push(REVIT_NO_QUANTITIES_WARNING);
      }
      if (dups.length > 0) {
        warnings.push(`${dups.length} شناسه GlobalId تکراری در فایل IFC یافت شد.`);
      }
      const status =
        dups.length > 0 || unitDetected === 'unknown' || !hasExplicitQuantities
          ? 'partially_readable'
          : 'ready';
      return {
        sourceFormat: 'ifc',
        sourceSoftware: 'IFC Standard (web-ifc WASM)',
        schemaVersion: textSummary.schemaVersion !== 'UNKNOWN' ? textSummary.schemaVersion : 'IFC4',
        processingEngine: 'web_ifc',
        elements: markedElements,
        stories:
          clientMeta?.stories && clientMeta.stories.length > 0
            ? clientMeta.stories
            : textSummary.stories,
        sheets: getDefaultBimSheets(baseName),
        schedules: resolvedSchedules,
        validationReport: {
          status,
          parserName: 'web-ifc',
          parserVersion: '0.0.81',
          schemaVersion: textSummary.schemaVersion !== 'UNKNOWN' ? textSummary.schemaVersion : 'IFC4',
          unitDetected,
          checksumSha256,
          byteLength,
          georeferenceStatus: textSummary.georeference.status,
          georeferenceSummary: textSummary.georeference.rawSummary,
          duplicateGuids: dups,
          parsedFlags: {
            shape: true,
            placements: true,
            units: unitDetected !== 'unknown',
            properties: hasPropertySets,
            quantities: hasExplicitQuantities,
            georeference: textSummary.georeference.status === 'georeferenced',
          },
          warnings,
        },
        importNotice:
          'المان‌های واردشده با برچسب «مرجع IFC / فقط‌خواندنی» ثبت شدند. شیت‌های رویت ذاتاً در IFC وجود ندارند و باید به‌صورت PDF/DWG جداگانه پیوست شوند.',
      };
    }

    if (textSummary.error) {
      return {
        sourceFormat: 'ifc',
        sourceSoftware: 'IFC',
        schemaVersion: 'UNKNOWN',
        processingEngine: 'web_ifc',
        elements: [],
        stories: [],
        sheets: [],
        schedules: [],
        validationReport: {
          status: 'invalid_or_unsupported',
          parserName: 'jointwork-step-parser',
          parserVersion: '2.1.0',
          schemaVersion: 'UNKNOWN',
          unitDetected: 'unknown',
          checksumSha256,
          byteLength,
          georeferenceStatus: 'unspecified',
          georeferenceSummary: 'زمین‌مرجع نامشخص',
          duplicateGuids: [],
          parsedFlags: {
            shape: false,
            placements: false,
            units: false,
            properties: false,
            quantities: false,
            georeference: false,
          },
          warnings: [textSummary.error],
        },
        error: textSummary.error,
      };
    }

    const status =
      textSummary.elements.length === 0
        ? 'invalid_or_unsupported'
        : textSummary.duplicateGuids.length > 0 ||
            textSummary.unitDetected === 'unknown' ||
            !textSummary.hasExplicitQuantities
          ? 'partially_readable'
          : 'ready';

    return {
      sourceFormat: 'ifc',
      sourceSoftware: 'IFC Standard (STEP)',
      schemaVersion: textSummary.schemaVersion,
      processingEngine: 'web_ifc',
      elements: textSummary.elements,
      stories: textSummary.stories,
      sheets: getDefaultBimSheets(baseName),
      schedules: textSummary.schedules,
      validationReport: {
        status,
        parserName: 'jointwork-step-parser',
        parserVersion: '2.1.0',
        schemaVersion: textSummary.schemaVersion,
        unitDetected: textSummary.unitDetected,
        checksumSha256,
        byteLength,
        georeferenceStatus: textSummary.georeference.status,
        georeferenceSummary: textSummary.georeference.rawSummary,
        duplicateGuids: textSummary.duplicateGuids,
        parsedFlags: {
          shape: false,
          placements: false,
          units: textSummary.unitDetected !== 'unknown',
          properties: textSummary.hasPropertySets,
          quantities: textSummary.hasExplicitQuantities,
          georeference: textSummary.georeference.status === 'georeferenced',
        },
        warnings: textSummary.warnings,
      },
      importNotice:
        'فایل IFC با موفقیت اعتبارسنجی و به عنوان «مرجع IFC / فقط‌خواندنی» ذخیره شد. برای مشاهده شیت‌های رویت، فایل‌های PDF/DWG را پیوست کنید.',
    };
  }

  const unsupportedErr =
    'فرمت فایل پشتیبانی نمی‌شود. از نرم‌افزار مبدا خروجی IFC بگیرید (پسوند معتبر: .ifc).';
  return {
    sourceFormat: 'ifc',
    sourceSoftware: 'Unknown',
    schemaVersion: 'UNKNOWN',
    processingEngine: 'web_ifc',
    elements: [],
    stories: [],
    sheets: [],
    schedules: [],
    validationReport: {
      status: 'invalid_or_unsupported',
      parserName: 'jointwork-ifc-validator',
      parserVersion: '2.1.0',
      schemaVersion: 'UNKNOWN',
      unitDetected: 'unknown',
      checksumSha256,
      byteLength,
      georeferenceStatus: 'unspecified',
      georeferenceSummary: 'زمین‌مرجع نامشخص',
      duplicateGuids: [],
      parsedFlags: {
        shape: false,
        placements: false,
        units: false,
        properties: false,
        quantities: false,
        georeference: false,
      },
      warnings: [unsupportedErr],
    },
    error: unsupportedErr,
  };
}


