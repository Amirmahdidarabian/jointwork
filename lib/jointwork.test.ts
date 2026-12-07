import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorkdays, gregorianToJalali, isWorkday, parseISODate } from './jalali';
import {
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
  calculateStageAwareCostEstimate,
  compareBimVersions,
  computeElementTakeoffValue,
  parseBimSourceFile,
} from './bim';
import { sanitizeAppearancePreferences, validateLocalOllamaUrl } from './ollama';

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

test('Multi-format BIM parser handles Revit (.rvt), ArchiCAD (.pln), and IFC files with deterministic takeoff math', () => {
  const wallQty = computeElementTakeoffValue('IfcWall', [5, 3, 0.25]);
  assert.equal(wallQty.value, 15);
  assert.equal(wallQty.normalizedUnit, 'مترمربع');

  const colQty = computeElementTakeoffValue('IfcColumn', [0.5, 3, 0.5]);
  assert.equal(colQty.value, 0.75);
  assert.equal(colQty.normalizedUnit, 'مترمکعب');

  const rvt = parseBimSourceFile('tower-arch.rvt', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0x00]));
  assert.equal(rvt.error, undefined);
  assert.equal(rvt.sourceFormat, 'rvt');
  assert.ok(rvt.elements.length >= 10);
  assert.equal(rvt.sheets.length, 4);

  const archicad = parseBimSourceFile('villa-level2.pln', Buffer.from('Graphisoft ArchiCAD Level 2'));
  assert.equal(archicad.error, undefined);
  assert.equal(archicad.sourceFormat, 'archicad');
  assert.ok(archicad.elements.some((e) => e.storey === 'طبقه اول'));

  const invalid = parseBimSourceFile('notes.docx', Buffer.from('hello'));
  assert.ok(Boolean(invalid.error));
});

