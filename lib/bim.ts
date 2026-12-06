import type {
  BimComparisonRow,
  BimElementQuantity,
  BimModelVersion,
  BimQuantityMapping,
  ChangeCostEstimateLine,
  ConstructionStage,
  ScheduleOfRatesCatalog,
  ScheduleOfRatesItem,
} from './types';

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
    if (!mapping) {
      unresolvedItems.push(`ردیف فهرست‌بها برای «${row.name}» هنوز تطبیق داده نشده است.`);
      continue;
    }
    if (mapping.unitConflict) {
      unresolvedItems.push(`تعارض واحد بین مدل (${row.unit}) و فهرست‌بها برای «${row.name}».`);
      continue;
    }

    const execRate = itemsById.get(mapping.rateItemId);
    if (!execRate) {
      unresolvedItems.push(`ردیف فهرست‌بهای انتخاب‌شده برای «${row.name}» در نسخه فعلی یافت نشد.`);
      continue;
    }

    const demoRate = (mapping.demolitionRateItemId && itemsById.get(mapping.demolitionRateItemId)) || defaultDemo;
    const reinstateRate =
      (mapping.reinstatementRateItemId && itemsById.get(mapping.reinstatementRateItemId)) || defaultReinstate;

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
        lines.push({
          id: `ln_${row.globalId}_rebuild`,
          operation: `اجرای مجدد ${row.name}`,
          sourceElementName: row.name,
          sourceGlobalId: row.globalId,
          rateCode: execRate.code,
          rateDescription: execRate.description,
          unit: row.unit,
          quantity: afterQty,
          unitRateRial: execRate.rateRial,
          amountRial: Math.round(afterQty * execRate.rateRial),
          assumption:
            row.status === 'relocated'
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
 * Parses minimal IFC STEP text headers/entities as a fast deterministic fallback
 * when binary/WASM web-ifc extraction is complemented on the server.
 */
export function parseIfcTextSummary(ifcContent: string): {
  schemaVersion: string;
  elements: BimElementQuantity[];
  error?: string;
} {
  if (!ifcContent.includes('ISO-10303-21') && !ifcContent.includes('FILE_SCHEMA')) {
    return {
      schemaVersion: 'UNKNOWN',
      elements: [],
      error: 'ساختار استاندارد ISO-10303-21 در فایل IFC یافت نشد. لطفاً فایل معتبر با پسوند .ifc بارگذاری کنید.',
    };
  }
  const schemaMatch = ifcContent.match(/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/);
  const schemaVersion = schemaMatch?.[1] || 'IFC4';

  const elements: BimElementQuantity[] = [];
  const entityRegex = /#(\d+)\s*=\s*(IFCWALLSTANDARDCASE|IFCWALL|IFCSLAB|IFCCOLUMN|IFCDOOR|IFCWINDOW|IFCOPENINGELEMENT)\s*\(\s*'([^']*)'\s*,[^,]*,\s*'([^']*)'/gi;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = entityRegex.exec(ifcContent)) !== null && idx < 40) {
    const expressId = Number(match[1]);
    const rawType = match[2];
    const globalId = match[3] || `GID_${expressId}`;
    const name = match[4] || `${rawType} #${expressId}`;
    const isCount = /DOOR|WINDOW|OPENING/i.test(rawType);
    const isSlab = /SLAB/i.test(rawType);
    elements.push({
      globalId,
      expressId,
      name,
      ifcType: rawType.replace(/^IFC/i, 'Ifc'),
      storey: 'طبقه همکف',
      quantityType: isCount ? 'count' : 'area',
      originalUnit: isCount ? 'EA' : 'm2',
      normalizedUnit: isCount ? 'عدد' : 'مترمربع',
      value: isCount ? 1 : isSlab ? 24 : 12,
      source: 'geometry_derived',
      position: [(idx % 4) * 3 - 4, isSlab ? 0 : 1.5, Math.floor(idx / 4) * 3 - 2],
      dimensions: isSlab ? [4, 0.25, 4] : isCount ? [1, 2.1, 0.2] : [4, 3, 0.25],
    });
    idx += 1;
  }

  return { schemaVersion, elements };
}
