import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorkdays, gregorianToJalali, isWorkday, parseISODate } from './jalali';
import {
  computeCriticalPath,
  detectDependencyCycle,
  evaluateLockedDateConflicts,
  previewScheduleChange,
  recalculateProjectSchedule,
} from './scheduler';
import { createSeedDatabase } from './seed';
import { getAccessibleProjects, hasProjectPermission } from './rbac';
import { renameSpeakerAcrossSegments, overrideSingleSegmentSpeaker } from './speakers';
import { computeOverallSkillScore, recommendAssignees } from './recommendations';
import { reviewDecisionAction } from './approvals';
import {
  canFinalizePurchase,
  computeInvoiceDataHash,
  computePurchaseMetrics,
  detectPurchaseDiscrepancies,
} from './procurement';
import {
  calculateFullModelBoq,
  calculateStageAwareCostEstimate,
  compareBimVersions,
  computeElementTakeoffValue,
  parseBimSourceFile,
  resolveAutoRateForElement,
} from './bim';
import { sanitizeAppearancePreferences, validateLocalOllamaUrl } from './ollama';
import {
  DEFAULT_CONSTRUCTION_COMPOSITES,
  buildBonsaiSpatialTree,
  computeCompositeUValue,
  createRectangularWallsFromCorners,
  createSlabFromCorners,
  createWallOrBeamFromPoints,
  exportElementsToIfcStep,
  findArchiCadSnap,
  generateParametricBuilding,
  getCompositeTotalThicknessM,
  updateStoryAndShiftElements,
} from './bimCad';

test('Jalali calendar & Iranian workday arithmetic skips Fridays', () => {
  const [jy, jm, jd] = gregorianToJalali(2026, 11, 22);
  assert.equal(jy, 1405);
  assert.equal(jm, 9);
  assert.equal(jd, 1);
  // 2026-12-04 is a Friday
  assert.equal(isWorkday(parseISODate('2026-12-04')), false);
  // 1 workday after Thursday 2026-12-03 is Saturday 2026-12-05
  assert.equal(addWorkdays('2026-12-03', 1), '2026-12-05');
});

test('Deterministic Gantt detects cycles, propagates successors, preserves baseline, and holds locked dates', () => {
  const db = createSeedDatabase();
  const aftabTasks = db.tasks.filter((t) => t.projectId === 'prj_aftab');

  // Cycle check
  const cyclic = aftabTasks.map((t) =>
    t.id === 'tsk_aftab_1' ? { ...t, dependencyIds: ['tsk_aftab_2'] } : t
  );
  assert.equal(detectDependencyCycle(cyclic).ok, false);

  // Locked concrete pour at Thursday 2026-12-10T08:00 vs surveying finishing 2026-12-10T10:00
  const recalc = recalculateProjectSchedule(aftabTasks);
  const pour = recalc.tasks.find((t) => t.id === 'tsk_aftab_pour')!;
  assert.equal(pour.startDate, '2026-12-10');
  assert.equal(pour.lockedDateTime, '2026-12-10T08:00');
  const conflicts = evaluateLockedDateConflicts(recalc.tasks);
  assert.ok(conflicts.some((c) => c.lockedTaskId === 'tsk_aftab_pour' && c.severity === 'conflict' && c.overlapMinutes === 120));

  // Preview extending tsk_aftab_2 by +2 days
  const { preview } = previewScheduleChange({
    tasks: aftabTasks,
    scheduleVersion: 3,
    spec: { kind: 'extend_task', targetTaskId: 'tsk_aftab_2', durationDeltaDays: 2 },
  });
  assert.ok(preview.affectedTasks.some((d) => d.taskId === 'tsk_aftab_2' && d.deltaDays === 2));
});

test('Project-scoped RBAC keeps jobTitle distinct from projectRole and isolates project access', () => {
  const db = createSeedDatabase();
  const saraProjects = getAccessibleProjects(db, 'usr_sara').map((p) => p.id);
  assert.deepEqual(saraProjects.sort(), ['prj_aftab', 'prj_sepehr']);
  assert.equal(hasProjectPermission(db, 'usr_sara', 'prj_pardis', 'view_project'), false);
  assert.equal(hasProjectPermission(db, 'usr_sara', 'prj_aftab', 'assign_tasks'), true);
  assert.equal(hasProjectPermission(db, 'usr_sara', 'prj_sepehr', 'assign_tasks'), false);
  assert.equal(hasProjectPermission(db, 'usr_sara', 'prj_aftab', 'verify_invoices'), false);
  assert.equal(hasProjectPermission(db, 'usr_amir', 'prj_aftab', 'verify_invoices'), true);
});

test('Speaker diarization naming updates group segments while individual segment override stays isolated', () => {
  const db = createSeedDatabase();
  const mtg = db.meetings[0];
  const renamed = renameSpeakerAcrossSegments(mtg, 'SPK_1', 'سارا رضایی');
  const overridden = overrideSingleSegmentSpeaker(renamed, 'seg_4', 'امیرمهدی دارابیان');
  const renamedAgain = renameSpeakerAcrossSegments(overridden, 'SPK_1', 'مهندس رضایی');
  assert.equal(renamedAgain.transcriptSegments.find((s) => s.id === 'seg_1')?.speakerName, 'مهندس رضایی');
  assert.equal(renamedAgain.transcriptSegments.find((s) => s.id === 'seg_4')?.speakerName, 'امیرمهدی دارابیان');
});

test('Procurement metrics (90 est / 100 rec / 85 consumed => 10 over, 15 stock) & strict invoice verification gate', () => {
  const db = createSeedDatabase();
  const cement = db.purchases.find((p) => p.id === 'pur_cement_1')!;
  const invoice = db.purchaseInvoices.find((i) => i.id === 'inv_1024')!;

  const metrics = computePurchaseMetrics(cement, db.materialUsages);
  assert.equal(metrics.estimatedQuantity, 90);
  assert.equal(metrics.receivedQuantity, 100);
  assert.equal(metrics.consumedQuantity, 85);
  assert.equal(metrics.overpurchaseQuantity, 10);
  assert.equal(metrics.remainingStock, 15);

  // Discrepancies include overpurchase (10 bags) and comparable price variance (15,000 Toman)
  const discs = detectPurchaseDiscrepancies(cement, db.materialUsages, db.rateCatalogs, db.purchaseInvoices, []);
  assert.ok(discs.some((d) => d.type === 'overpurchase'));
  assert.ok(discs.some((d) => d.type === 'price_variance'));

  // Invoice uploaded alone MUST remain blocked before verification
  const gateBefore = canFinalizePurchase(cement, invoice);
  assert.equal(gateBefore.allowed, false);

  // Documented verification enables finalization
  invoice.status = 'verified';
  invoice.verifiedAttachmentVersion = invoice.attachmentVersion;
  invoice.verifiedDataHash = computeInvoiceDataHash(invoice);
  assert.equal(canFinalizePurchase(cement, invoice).allowed, true);

  // Changing invoice total after verification invalidates gate!
  invoice.totalAmountRial += 1_000_000;
  assert.equal(canFinalizePurchase(cement, invoice).allowed, false);
});

test('BIM/IFC version comparison detects 12->15m2 change AND 1m equal-area relocation + stage-aware estimates', () => {
  const db = createSeedDatabase();
  const v2 = db.bimVersions.find((v) => v.id === 'bim_v2')!;
  const v3 = db.bimVersions.find((v) => v.id === 'bim_v3')!;
  const catalog = db.rateCatalogs[0]!;

  const cmp = compareBimVersions(v2, v3);
  const corridor = cmp.find((r) => r.globalId === '2O2Fr$t4X7Zf8NOew3FNr2')!;
  const entry = cmp.find((r) => r.globalId === '3K8Lm$p2Q9Xr4PVdw7GHy5')!;
  const opening = cmp.find((r) => r.globalId === '1B9Wq$x8M4Tn6CZkt2JVu8')!;

  assert.equal(corridor.beforeValue, 12);
  assert.equal(corridor.afterValue, 15);
  assert.equal(corridor.deltaValue, 3);
  assert.equal(entry.deltaValue, 0);
  assert.equal(entry.displacementMeters, 1);
  assert.equal(entry.status, 'relocated');
  assert.equal(opening.status, 'added');

  // Compare pre-construction vs installed cost estimate for corridor wall
  const preEst = calculateStageAwareCostEstimate({
    comparisonRows: cmp,
    mappings: db.bimMappings,
    catalog,
    stage: 'unstarted',
    focusGlobalIds: [corridor.globalId],
  });
  const postEst = calculateStageAwareCostEstimate({
    comparisonRows: cmp,
    mappings: db.bimMappings,
    catalog,
    stage: 'installed',
    focusGlobalIds: [corridor.globalId],
  });

  // Pre-construction: 3m2 * 900,000 Toman = 2,700,000 Toman (27,000,000 Rials)
  assert.equal(preEst.netCostRial, 27_000_000);
  // Installed: demolition 12*250k (3M) + rebuild 15*900k (13.5M) + reinstate 10*200k (2M) = 18.5M Toman (185,000,000 Rials)
  assert.equal(postEst.netCostRial, 185_000_000);
  assert.ok(postEst.lines.length > preEst.lines.length);

  // Equal-quantity relocated wall under installed stage generates demolition + rebuild + reinstate cost!
  const relocInstalled = calculateStageAwareCostEstimate({
    comparisonRows: cmp,
    mappings: db.bimMappings,
    catalog,
    stage: 'installed',
    focusGlobalIds: [entry.globalId],
  });
  assert.ok(relocInstalled.netCostRial > 0);
});

test('Architecture 10-criteria rubric, overloaded/unknown capacity flags, and idempotent approval', () => {
  const db = createSeedDatabase();
  const archRubric = db.rubrics.find((r) => r.discipline === 'architecture')!;
  assert.equal(archRubric.criteria.length, 10);
  assert.equal(computeOverallSkillScore(archRubric, db.skillAssessments[0].scores), 87);

  const recs = recommendAssignees({
    db,
    projectId: 'prj_aftab',
    discipline: 'architecture',
    startDate: '2026-12-06',
    endDate: '2026-12-10',
    estimatedHours: 24,
    viewerUserId: 'usr_amir',
  });
  assert.ok(recs.some((r) => r.userId === 'usr_sara' && r.unknownCapacity === true));
  assert.ok(recs.some((r) => r.userId === 'usr_reza' && r.isOverloaded === true));

  // Idempotent approval check
  const first = reviewDecisionAction(db, {
    decisionId: 'dec_12',
    reviewerId: 'usr_amir',
    action: 'approved',
    expectedScheduleVersion: 3,
    idempotencyKey: 'k_test_1',
  });
  assert.equal(first.ok, true);
  const auditCountAfterFirst = db.auditEvents.length;
  const replay = reviewDecisionAction(db, {
    decisionId: 'dec_12',
    reviewerId: 'usr_amir',
    action: 'approved',
    expectedScheduleVersion: 3,
    idempotencyKey: 'k_test_1',
  });
  assert.equal(replay.ok, true);
  if (replay.ok) assert.equal(replay.idempotentReplay, true);
  assert.equal(db.auditEvents.length, auditCountAfterFirst);
});

test('Local Ollama URL validation allows local hosts, blocks metadata/external/arbitrary URLs, and sanitizes font size & themes', () => {
  assert.equal(validateLocalOllamaUrl('http://127.0.0.1:11434').ok, true);
  assert.equal(validateLocalOllamaUrl('http://localhost:11434/').ok, true);
  assert.equal(validateLocalOllamaUrl('http://host.docker.internal:11434').ok, true);
  assert.equal(validateLocalOllamaUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateLocalOllamaUrl('http://192.168.1.50:11434').ok, false);
  assert.equal(validateLocalOllamaUrl('https://evil.example.com:11434').ok, false);
  assert.equal(validateLocalOllamaUrl('http://user:pass@127.0.0.1:11434').ok, false);

  const clampedHigh = sanitizeAppearancePreferences({
    uiStyle: 'midnight_blueprint',
    fontSizePx: 40,
    fontPairing: 'sultan_nazanin',
    compactDensity: true,
  });
  assert.equal(clampedHigh.uiStyle, 'midnight_blueprint');
  assert.equal(clampedHigh.fontSizePx, 22);
  assert.equal(clampedHigh.compactDensity, true);

  const clampedLow = sanitizeAppearancePreferences({
    uiStyle: 'architectural_sand',
    fontSizePx: 8,
  });
  assert.equal(clampedLow.uiStyle, 'architectural_sand');
  assert.equal(clampedLow.fontSizePx, 14);
});

test('Honest BIM parser rejects native Revit (.rvt) and Archicad (.pln) with IFC export guidance and computes deterministic takeoff math', () => {
  const wallQty = computeElementTakeoffValue('IfcWall', [5, 3, 0.25]);
  assert.equal(wallQty.value, 15);
  assert.equal(wallQty.normalizedUnit, 'مترمربع');

  const colQty = computeElementTakeoffValue('IfcColumn', [0.5, 3, 0.5]);
  assert.equal(colQty.value, 0.75);
  assert.equal(colQty.normalizedUnit, 'مترمکعب');

  const rvt = parseBimSourceFile('tower-arch.rvt', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0x00]));
  assert.ok(Boolean(rvt.error));
  assert.ok(rvt.error?.includes('از نرم‌افزار مبدا خروجی IFC بگیرید'));
  assert.equal(rvt.elements.length, 0);

  const archicad = parseBimSourceFile('villa-level2.pln', Buffer.from('Graphisoft ArchiCAD Level 2'));
  assert.ok(Boolean(archicad.error));
  assert.ok(archicad.error?.includes('از نرم‌افزار مبدا خروجی IFC بگیرید'));
  assert.equal(archicad.elements.length, 0);

  const invalid = parseBimSourceFile('notes.docx', Buffer.from('hello'));
  assert.ok(Boolean(invalid.error));
});

test('ArchiCAD smart snap engine snaps to endpoint, midpoint, intersection, polar 45° guide, and grid', () => {
  const wallA = createWallOrBeamFromPoints([0, 0], [4, 0], {
    ifcType: 'IfcWall',
    name: 'Wall A',
    storey: 'طبقه همکف',
    storeyBaseY: 0,
    height: 3,
    thickness: 0.25,
    referenceLine: 'center',
  })!;
  const wallB = createWallOrBeamFromPoints([2, -2], [2, 2], {
    ifcType: 'IfcWall',
    name: 'Wall B',
    storey: 'طبقه همکف',
    storeyBaseY: 0,
    height: 3,
    thickness: 0.25,
    referenceLine: 'center',
  })!;
  assert.ok(wallA && wallB);
  assert.equal(wallA.value, 12); // 4m * 3m = 12 m2

  const snapOpts = {
    snapGrid: true,
    gridStep: 0.25,
    snapElements: true,
    snapAngles: true,
    toleranceMeters: 0.45,
  };

  // Endpoint snap near (4, 0)
  const ep = findArchiCadSnap([3.88, 0.12], [wallA], snapOpts);
  assert.equal(ep.kind, 'endpoint');
  assert.deepEqual(ep.point, [4, 0]);

  // Midpoint snap near (2, 0) on wallA alone
  const mid = findArchiCadSnap([2.05, 0.08], [wallA], snapOpts);
  assert.equal(mid.kind, 'midpoint');
  assert.deepEqual(mid.point, [2, 0]);

  // Intersection snap between wallA and wallB at (2, 0)
  const inter = findArchiCadSnap([2.06, 0.06], [wallA, wallB], snapOpts);
  assert.equal(inter.kind, 'intersection');
  assert.deepEqual(inter.point, [2, 0]);

  // Polar 45° guide snap from origin (0, 0)
  const guide = findArchiCadSnap([3.1, 3.0], [], snapOpts, [0, 0]);
  assert.equal(guide.kind, 'guide');
  assert.equal(guide.guideLines.length, 1);

  // Outer reference line offset shifts wall center by +thickness/2
  const outerWall = createWallOrBeamFromPoints([0, 0], [4, 0], {
    ifcType: 'IfcWall',
    name: 'Outer Ref Wall',
    storey: 'طبقه همکف',
    storeyBaseY: 0,
    height: 3,
    thickness: 0.3,
    referenceLine: 'outer',
  })!;
  assert.equal(outerWall.position[2], 0.15);

  // Angled 45° wall computes exact length & non-zero rotationY
  const diagWall = createWallOrBeamFromPoints([0, 0], [3, 4], {
    ifcType: 'IfcWall',
    name: 'Diagonal Wall',
    storey: 'طبقه همکف',
    storeyBaseY: 0,
    height: 3,
    thickness: 0.25,
    referenceLine: 'center',
  })!;
  assert.equal(diagWall.dimensions[0], 5);
  assert.ok(Math.abs(diagWall.rotationY ?? 0) > 0.1);

  const slab = createSlabFromCorners([-2, -2], [2, 3], {
    name: 'Test Slab',
    storey: 'طبقه همکف',
    storeyBaseY: 0,
    thickness: 0.25,
  })!;
  assert.equal(slab.value, 20);
});

test('BonsaiBIM parametric building generator builds multi-storey spatial tree, stories, and IFC4 MaterialLayerSet STEP', () => {
  const { elements, stories } = generateParametricBuilding({
    baysX: 2,
    baysZ: 1,
    spanX: 4,
    spanZ: 4,
    storeys: 2,
    storeyHeight: 3.2,
    wallThickness: 0.3,
    extCompositeId: 'EXT_W30',
    intCompositeId: 'INT_W15',
  });
  assert.ok(elements.length >= 25);
  assert.equal(stories.length, 2);
  assert.equal(stories[0].elevation, 0);
  assert.equal(stories[1].elevation, 3.52); // 3.2m clear + 0.32m SLB_F32 composite floor slab

  // Verify exterior and interior walls use distinct multi-layer composites
  assert.ok(elements.some((e) => e.compositeId === 'EXT_W30'));
  assert.ok(elements.some((e) => e.compositeId === 'INT_W15'));

  const tree = buildBonsaiSpatialTree(elements);
  assert.equal(tree.length, 2);
  assert.equal(tree[0].name, 'طبقه همکف');
  assert.equal(tree[1].name, 'طبقه اول');
  assert.ok(tree[1].elevation > tree[0].elevation);

  const step = exportElementsToIfcStep({
    projectName: 'مجتمع آفتاب',
    modelName: 'مدل معماری',
    elements,
  });
  assert.ok(step.startsWith('ISO-10303-21;'));
  assert.ok(step.includes("FILE_SCHEMA(('IFC4'));"));
  assert.ok(step.includes('IFCBUILDINGSTOREY'));
  assert.ok(step.includes('IFCMATERIALLAYERSET'));
  assert.ok(step.includes('IFCRELASSOCIATESMATERIAL'));
  assert.ok(step.includes('IFCRELCONTAINEDINSPATIALSTRUCTURE'));
  assert.ok(step.includes('IFCPROPERTYSET'));
  assert.ok(step.trim().endsWith('END-ISO-10303-21;'));
});

test('Story level height edits cascade to upper stories & linked walls, and Composite assemblies calculate thickness & U-value', () => {
  const extComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'EXT_W30')!;
  const intComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'INT_W15')!;
  assert.equal(getCompositeTotalThicknessM(extComp), 0.3);
  assert.equal(getCompositeTotalThicknessM(intComp), 0.15);
  // Insulated exterior wall has significantly better (lower) U-value than thin interior partition
  const uExt = computeCompositeUValue(extComp);
  const uInt = computeCompositeUValue(intComp);
  assert.ok(uExt > 0.2 && uExt < 0.8);
  assert.ok(uExt < uInt);

  const { elements, stories } = generateParametricBuilding({
    baysX: 1,
    baysZ: 1,
    spanX: 5,
    spanZ: 4,
    storeys: 3,
    storeyHeight: 3.0,
    wallThickness: 0.3,
  });
  const shifted = updateStoryAndShiftElements(stories, elements, stories[0].id, {
    heightToNext: 3.6,
  });
  assert.equal(shifted.stories[0].heightToNext, 3.6);
  assert.equal(shifted.stories[1].elevation, 3.6);
  assert.equal(shifted.stories[2].elevation, 6.92); // 3.6 + 3.32 (3.0 clear + 0.32 slab)
  const groundWall = shifted.elements.find((e) => e.storey === stories[0].name && e.ifcType === 'IfcWall')!;
  assert.equal(groundWall.dimensions[1], 3.35); // 3.6 - 0.25 slab thickness

  // Rectangular 4-wall room generator produces 4 closed perimeter walls
  const roomWalls = createRectangularWallsFromCorners([0, 0], [5, 4], {
    namePrefix: 'دیوار پیرامونی',
    storey: 'طبقه همکف',
    storeyBaseY: 0,
    height: 3.0,
    thickness: 0.3,
    referenceLine: 'center',
    compositeId: 'EXT_W30',
  });
  assert.equal(roomWalls.length, 4);
  assert.ok(roomWalls.every((w) => w.compositeId === 'EXT_W30'));

  // ArchiCAD quarter-division snap (25%) & Trace-underlay snapping
  const longWall = createWallOrBeamFromPoints([0, 0], [8, 0], {
    ifcType: 'IfcWall',
    name: 'Long Wall',
    storey: 'طبقه اول',
    storeyBaseY: 3.2,
    height: 3,
    thickness: 0.3,
    referenceLine: 'center',
  })!;
  const divSnap = findArchiCadSnap(
    [2.04, 0.05],
    [longWall],
    {
      snapGrid: true,
      gridStep: 0.25,
      snapElements: true,
      snapAngles: true,
      snapDivisions: true,
      toleranceMeters: 0.35,
    }
  );
  assert.equal(divSnap.kind, 'division');
  assert.deepEqual(divSnap.point, [2, 0]);
  assert.equal(divSnap.divisionTicks?.length, 3);

  // Trace reference snap to story-below wall endpoint
  const traceSnap = findArchiCadSnap(
    [7.92, 0.06],
    [],
    {
      snapGrid: true,
      gridStep: 0.25,
      snapElements: true,
      snapAngles: true,
      toleranceMeters: 0.35,
    },
    null,
    [longWall]
  );
  assert.equal(traceSnap.kind, 'endpoint');
  assert.deepEqual(traceSnap.point, [8, 0]);
});

test('Newly constructed walls on blank-start BIM models auto-match rates and appear in live BOQ and stage-aware cost estimates', () => {
  const db = createSeedDatabase();
  const catalog = db.rateCatalogs[0]!;

  // 1. Blank model (0 elements) -> draw 4-wall room (5m x 4m, H=3m => perimeter 18m => 54 m2)
  const blankVersion = {
    ...db.bimVersions[0]!,
    id: 'bim_blank_test',
    versionNumber: 4,
    elements: [],
  };
  const roomWalls = createRectangularWallsFromCorners([0, 0], [5, 4], {
    namePrefix: 'دیوار خارجی جدید',
    storey: 'طبقه همکف',
    storeyBaseY: 0,
    height: 3.0,
    thickness: 0.3,
    referenceLine: 'center',
    compositeId: 'EXT_W30',
  });
  const drawnVersion = {
    ...blankVersion,
    id: 'bim_drawn_test',
    versionNumber: 5,
    elements: roomWalls,
  };

  // Auto-rate resolver matches IfcWall without manual mapping
  const wallRate = resolveAutoRateForElement('IfcWall', 'مترمربع', catalog, 'دیوار خارجی جدید');
  assert.ok(wallRate && wallRate.item.rateRial > 0);
  assert.equal(wallRate.item.unit, 'مترمربع');

  // Full-model live BOQ totals all 4 walls accurately (54 m2)
  const boq = calculateFullModelBoq(roomWalls, [], catalog);
  assert.equal(boq.rows.length, 4);
  assert.equal(boq.totalWallAreaM2, 54);
  assert.equal(boq.totalCostRial, Math.round(54 * wallRate.item.rateRial));
  assert.ok(boq.rows.every((r) => r.isAutoMatched === true && r.amountRial > 0));

  // Stage-aware cost estimate includes all 4 newly constructed walls with zero demolition and zero unresolved items
  const cmp = compareBimVersions(blankVersion, drawnVersion);
  assert.equal(cmp.length, 4);
  assert.ok(cmp.every((r) => r.status === 'added'));

  const installedEstimate = calculateStageAwareCostEstimate({
    comparisonRows: cmp,
    mappings: [],
    catalog,
    stage: 'installed',
  });
  assert.equal(installedEstimate.unresolvedItems.length, 0);
  assert.equal(installedEstimate.lines.length, 4);
  assert.equal(installedEstimate.netCostRial, Math.round(54 * wallRate.item.rateRial));
  assert.ok(installedEstimate.lines.every((l) => !l.operation.includes('تخریب')));
});

test('CPM Critical Path identifies zero-float driving chain and positive float on non-critical branches', () => {
  const db = createSeedDatabase();
  const base = db.tasks[0]!;
  const tasks = [
    {
      ...base,
      id: 'cpm_a',
      title: 'شروع',
      startDate: '2026-12-01',
      endDate: '2026-12-03',
      durationDays: 3,
      dependencyIds: [],
    },
    {
      ...base,
      id: 'cpm_long',
      title: 'مسیر طولانی',
      startDate: '2026-12-05',
      endDate: '2026-12-10',
      durationDays: 6,
      dependencyIds: ['cpm_a'],
    },
    {
      ...base,
      id: 'cpm_short',
      title: 'مسیر فرعی کوتاه',
      startDate: '2026-12-05',
      endDate: '2026-12-06',
      durationDays: 2,
      dependencyIds: ['cpm_a'],
    },
    {
      ...base,
      id: 'cpm_end',
      title: 'پایان',
      startDate: '2026-12-12',
      endDate: '2026-12-13',
      durationDays: 2,
      dependencyIds: ['cpm_long', 'cpm_short'],
    },
  ];

  const cpm = computeCriticalPath(tasks);
  assert.equal(cpm.get('cpm_a')?.isCritical, true);
  assert.equal(cpm.get('cpm_long')?.isCritical, true);
  assert.equal(cpm.get('cpm_end')?.isCritical, true);
  assert.equal(cpm.get('cpm_short')?.isCritical, false);
  assert.ok((cpm.get('cpm_short')?.totalFloatDays ?? 0) >= 3);
});




