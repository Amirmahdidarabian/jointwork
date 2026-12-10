import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSeedDatabase } from './seed';
import { getAccessibleProjects, getEligibleReportRecipients, isSystemAdminUser } from './rbac';
import {
  checkAuthRateLimit,
  sanitizeUserForPeer,
  signSessionToken,
  verifySessionToken,
  verifySessionTokenPayload,
} from './auth';
import { CURRENT_SCHEMA_VERSION, readDatabaseFromFile } from './db';
import { reviewReportAction, submitReportForReview } from './approvals';
import { getTodayISODate, isValidISODate } from './jalali';
import { AIProviderError, transcribeAudioWithGemini } from './ai';
import { parseAudioDurationSecFromBuffer, resolveMeetingDurationSec } from './audioDuration';
import { areUnitsEquivalent, normalizeMeasurementUnit } from './units';
import { calculateStageAwareCostEstimate } from './bim';
import { getProjectScheduleEnd } from './scheduler';
import { buildMinimalXlsxBuffer, readXlsxFirstSheetRows } from './xlsxReader';

test('getAccessibleProjects excludes projects where view_project permission is revoked', () => {
  const db = createSeedDatabase();
  // Sara is team_lead on prj_aftab and team_member on prj_sepehr
  const before = getAccessibleProjects(db, 'usr_sara').map((p) => p.id);
  assert.ok(before.includes('prj_sepehr'));

  // Revoke view_project for team_member on prj_sepehr
  const matrix = db.rolePermissions.find((rp) => rp.projectId === 'prj_sepehr')!;
  matrix.roles.team_member.view_project = false;

  const after = getAccessibleProjects(db, 'usr_sara').map((p) => p.id);
  assert.equal(after.includes('prj_sepehr'), false);
  assert.equal(after.includes('prj_aftab'), true);
});

test('getEligibleReportRecipients excludes team_lead when default approve_changes permission is false', () => {
  const db = createSeedDatabase();
  // In prj_aftab: usr_amir is project_manager (approve_changes=true), usr_sara is team_lead (approve_changes=false)
  const recipients = getEligibleReportRecipients(db, 'prj_aftab');
  const ids = recipients.map((r) => r.userId);
  assert.equal(ids.includes('usr_amir'), true);
  assert.equal(ids.includes('usr_sara'), false);

  // If project admin explicitly grants approve_changes to team_lead, Sara becomes eligible
  const matrix = db.rolePermissions.find((rp) => rp.projectId === 'prj_aftab')!;
  matrix.roles.team_lead.approve_changes = true;
  const updatedIds = getEligibleReportRecipients(db, 'prj_aftab').map((r) => r.userId);
  assert.equal(updatedIds.includes('usr_sara'), true);
});

test('signSessionToken encodes sessionVersion so logout/password-change revokes older tokens', () => {
  const now = 1_750_000_000_000;
  const v1 = signSessionToken('usr_1', now, 1);
  const v2 = signSessionToken('usr_1', now, 2);

  const p1 = verifySessionTokenPayload(v1, now + 1000);
  const p2 = verifySessionTokenPayload(v2, now + 1000);
  assert.ok(p1 && p2);
  assert.equal(p1.userId, 'usr_1');
  assert.equal(p1.sessionVersion, 1);
  assert.equal(p2.sessionVersion, 2);
  assert.notEqual(v1, v2);
  assert.equal(verifySessionToken(v2, now + 1000), 'usr_1');
});

test('sanitizeUserForPeer redacts peer email and phone while keeping directory metadata', () => {
  const db = createSeedDatabase();
  const user = db.users[0];
  const peer = sanitizeUserForPeer(user, false);
  const selfOrMgr = sanitizeUserForPeer(user, true);

  assert.equal('passwordHash' in peer, false);
  assert.equal(peer.email, '');
  assert.equal(peer.phone, '');
  assert.equal(peer.fullName, user.fullName);
  assert.equal(selfOrMgr.email, user.email);
});

test('readDatabaseFromFile preserves corrupt db.json with a .bak copy instead of overwriting', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jw-db-test-'));
  const dbFile = path.join(tmpDir, 'db.json');
  const corruptContent = '{"projects": [ BROKEN_JSON';
  fs.writeFileSync(dbFile, corruptContent, 'utf8');

  try {
    assert.throws(() => readDatabaseFromFile(dbFile), /آسیب دیده/);
    assert.equal(fs.readFileSync(dbFile, 'utf8'), corruptContent, 'Original corrupt file must remain intact');
    const files = fs.readdirSync(tmpDir);
    assert.ok(
      files.some((f) => f.startsWith('db.json.corrupt-') && f.endsWith('.bak')),
      'Backup copy of corrupt db.json must be created'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Report approval workflow enforces projectId scope, authorship, and valid status transitions', () => {
  const db = createSeedDatabase();
  const report = db.reports[0];
  report.status = 'draft';

  // Wrong projectId returns 404
  const wrongProj = submitReportForReview(db, {
    reportId: report.id,
    projectId: 'prj_nonexistent',
    actorId: report.authorId,
    recipientId: 'usr_amir',
  });
  assert.equal(wrongProj.ok, false);
  if (!wrongProj.ok) assert.equal(wrongProj.status, 404);

  // Reviewing a draft report directly (not pending_review) is blocked with 409
  const prematureReview = reviewReportAction(db, {
    reportId: report.id,
    projectId: report.projectId,
    reviewerId: 'usr_amir',
    action: 'approved',
  });
  assert.equal(prematureReview.ok, false);
  if (!prematureReview.ok) assert.equal(prematureReview.status, 409);

  // Author submits draft -> pending_review -> manager approves -> re-submitting approved is blocked with 409
  const sub = submitReportForReview(db, {
    reportId: report.id,
    projectId: report.projectId,
    actorId: report.authorId,
    recipientId: 'usr_amir',
  });
  assert.equal(sub.ok, true);

  const approved = reviewReportAction(db, {
    reportId: report.id,
    projectId: report.projectId,
    reviewerId: 'usr_amir',
    action: 'approved',
  });
  assert.equal(approved.ok, true);

  const resubmitApproved = submitReportForReview(db, {
    reportId: report.id,
    projectId: report.projectId,
    actorId: report.authorId,
    recipientId: 'usr_amir',
  });
  assert.equal(resubmitApproved.ok, false);
  if (!resubmitApproved.ok) assert.equal(resubmitApproved.status, 409);
});

test('isValidISODate strictly validates real Gregorian calendar dates', () => {
  assert.equal(isValidISODate('2026-12-10'), true);
  assert.equal(isValidISODate('2024-02-29'), true);
  assert.equal(isValidISODate('2026-02-29'), false);
  assert.equal(isValidISODate('2026-02-31'), false);
  assert.equal(isValidISODate('2026-13-01'), false);
  assert.equal(isValidISODate('not-a-date'), false);
});

test('transcribeAudioWithGemini blocks cloud upload when local-only AI mode has allowCloudFallback=false', async () => {
  await assert.rejects(
    () =>
      transcribeAudioWithGemini({
        audioBase64: Buffer.from('fake-audio').toString('base64'),
        mimeType: 'audio/webm',
        title: 'تست حریم خصوصی صدا',
        aiSettings: {
          provider: 'ollama_local',
          ollamaBaseUrl: 'http://127.0.0.1:11434',
          selectedModel: 'gpt-oss:20b',
          allowCloudFallback: false,
        },
      }),
    (err: unknown) =>
      err instanceof AIProviderError &&
      err.code === 'CLOUD_FALLBACK_DISABLED' &&
      err.status === 403
  );
});

test('parseAudioDurationSecFromBuffer and resolveMeetingDurationSec record real 2s WAV duration instead of 120s', () => {
  // Build a real 2-second 8000Hz 8-bit mono WAV (16000 bytes of PCM data)
  const pcmBytes = 16000;
  const wav = Buffer.alloc(44 + pcmBytes);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + pcmBytes, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(8000, 24); // sampleRate
  wav.writeUInt32LE(8000, 28); // byteRate
  wav.writeUInt16LE(1, 32); // blockAlign
  wav.writeUInt16LE(8, 34); // bitsPerSample
  wav.write('data', 36);
  wav.writeUInt32LE(pcmBytes, 40);

  assert.equal(parseAudioDurationSecFromBuffer(wav, 'clip.wav'), 2);
  // Even if an old client sends 120, server trusts real WAV duration = 2s
  assert.equal(
    resolveMeetingDurationSec({ buffer: wav, fileNameOrMime: 'clip.wav', clientDurationSec: 120 }),
    2
  );
  // Short client-only duration (2s) is preserved without clamping to 5s
  assert.equal(resolveMeetingDurationSec({ clientDurationSec: 2 }), 2);
});

test('areUnitsEquivalent treats m2 and مترمربع as compatible in BIM mapping and cost estimation', () => {
  assert.equal(normalizeMeasurementUnit('m2'), 'مترمربع');
  assert.equal(normalizeMeasurementUnit('m²'), 'مترمربع');
  assert.equal(normalizeMeasurementUnit('متر مربع'), 'مترمربع');
  assert.equal(areUnitsEquivalent('m2', 'مترمربع'), true);
  assert.equal(areUnitsEquivalent('m3', 'مترمکعب'), true);
  assert.equal(areUnitsEquivalent('pcs', 'عدد'), true);
  assert.equal(areUnitsEquivalent('m2', 'مترمکعب'), false);

  const db = createSeedDatabase();
  const catalog = db.rateCatalogs[0];
  const wallRate = catalog.items.find((i) => i.unit === 'مترمربع')!;
  const est = calculateStageAwareCostEstimate({
    comparisonRows: [
      {
        key: 'WALL_M2_TEST::area',
        globalId: 'WALL_M2_TEST',
        name: 'دیوار تست',
        ifcType: 'IfcWall',
        quantityType: 'area',
        status: 'quantity_changed',
        unit: 'm2',
        beforeValue: 10,
        afterValue: 15,
        deltaValue: 5,
        displacementMeters: 0,
        source: 'ifc_model',
        missingQuantity: false,
      },
    ],
    mappings: [
      {
        id: 'map_test_m2',
        projectId: catalog.projectId,
        elementGlobalId: 'WALL_M2_TEST',
        elementName: 'دیوار تست',
        modelUnit: 'm2',
        catalogId: catalog.id,
        rateItemId: wallRate.id,
        evidenceNote: 'تست تطبیق m2 با مترمربع',
        unitConflict: true, // even if stale flag was true, runtime checks equivalence
        confirmed: true,
        confirmedBy: 'usr_amir',
        confirmedAt: new Date().toISOString(),
      },
    ],
    catalog,
    stage: 'unstarted',
  });
  assert.equal(est.unresolvedItems.length, 0);
  assert.equal(est.netCostRial, Math.round(5 * wallRate.rateRial));
});

/**
 * Helper to synthesize a valid MPEG1 Layer III frame at 44100 Hz with a given bitrate index.
 * bitrateIdx 9 = 128 kbps (417 bytes), bitrateIdx 11 = 192 kbps (626 bytes), bitrateIdx 6 = 80 kbps (261 bytes).
 */
function buildMp3Frame(bitrateIdx: number): Buffer {
  const bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const kbps = bitrates[bitrateIdx];
  const frameSize = Math.floor((144 * kbps * 1000) / 44100);
  const buf = Buffer.alloc(frameSize, 0);
  // MPEG1 (11), Layer III (01), no CRC (1) => 0xFF 0xFB
  buf[0] = 0xff;
  buf[1] = 0xfb;
  // bitrateIdx in upper nibble, sampleRateIdx=0 (44100 Hz), padding=0 => (bitrateIdx << 4)
  buf[2] = (bitrateIdx << 4) & 0xf0;
  // stereo (00) => 0x00
  buf[3] = 0x00;
  return buf;
}

test('parseAudioDurationSecFromBuffer calculates accurate duration for VBR MP3 with and without Xing header', () => {
  // 8 seconds at 44100 Hz / 1152 samples per frame = ~306 frames
  const totalFrames = 306;
  // Mix 192 kbps first frame with 80 kbps frames so naive CBR estimate (~5s) would be wrong
  const frames: Buffer[] = [];
  for (let i = 0; i < totalFrames; i++) {
    frames.push(buildMp3Frame(i < 40 ? 11 : 6));
  }
  const headerlessVbr = Buffer.concat(frames);
  assert.equal(parseAudioDurationSecFromBuffer(headerlessVbr, 'vbr-no-xing.mp3'), 8);

  // Now attach a Xing header on frame 0 advertising 306 frames
  const xingFrame = buildMp3Frame(11);
  // Stereo MPEG1 Xing offset inside frame = 4 + 32 = 36
  xingFrame.write('Xing', 36, 'ascii');
  xingFrame.writeUInt32BE(0x01, 40); // flags: frames count present
  xingFrame.writeUInt32BE(totalFrames, 44);
  const withXing = Buffer.concat([xingFrame, ...frames.slice(1)]);
  assert.equal(parseAudioDurationSecFromBuffer(withXing, 'vbr-xing.mp3'), 8);
});

test('readDatabaseFromFile migrates legacy v1 finance flag, stale 120s meeting audio, and stale BIM m2 unitConflict', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jw-mig-'));
  const uploadsDir = path.join(tmpDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const dbFile = path.join(tmpDir, 'db.json');

  // Create a genuine 2-second WAV file in uploadsDir
  const sampleRate = 8000;
  const pcmBytes = sampleRate * 2 * 2;
  const wav = Buffer.alloc(44 + pcmBytes);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + pcmBytes, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(pcmBytes, 40);
  const audioKey = 'legacy_meeting_clip.wav';
  fs.writeFileSync(path.join(uploadsDir, audioKey), wav);

  const legacy = createSeedDatabase();
  delete legacy.schemaVersion;
  // Simulate legacy v1 bug where client user had isFinanceReviewer: true
  legacy.users[1].isFinanceReviewer = true;
  // Simulate legacy meeting stuck at fallback 120s
  legacy.meetings[0].audioFileId = audioKey;
  legacy.meetings[0].audioFileName = 'clip.wav';
  legacy.meetings[0].durationSec = 120;
  // Simulate legacy BIM mapping with stale unitConflict: true on m2 vs مترمربع
  const catalog = legacy.rateCatalogs[0];
  const wallRate = catalog.items.find((i) => i.unit === 'مترمربع')!;
  legacy.bimMappings.push({
    id: 'map_legacy_m2',
    projectId: catalog.projectId,
    elementGlobalId: 'WALL_LEGACY_M2',
    elementName: 'دیوار قدیمی',
    modelUnit: 'm2',
    catalogId: catalog.id,
    rateItemId: wallRate.id,
    evidenceNote: 'رکورد قدیمی',
    unitConflict: true,
    confirmed: false,
    confirmedBy: 'usr_amir',
    confirmedAt: new Date().toISOString(),
  });

  fs.writeFileSync(dbFile, JSON.stringify(legacy), 'utf8');

  const migrated = readDatabaseFromFile(dbFile, uploadsDir);
  assert.equal(migrated.schemaVersion, CURRENT_SCHEMA_VERSION);
  assert.equal(migrated.users[0].isSystemAdmin, true);
  assert.equal(migrated.users[1].isFinanceReviewer, false);
  assert.equal(migrated.meetings[0].durationSec, 2);
  const repairedMap = migrated.bimMappings.find((m) => m.id === 'map_legacy_m2')!;
  assert.equal(repairedMap.unitConflict, false);
  assert.equal(repairedMap.confirmed, true);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('isSystemAdminUser only authorizes system admin and not single-project role managers', () => {
  const db = createSeedDatabase();
  db.users[0].isSystemAdmin = true;
  db.users[1].isSystemAdmin = false;
  assert.equal(isSystemAdminUser(db, db.users[0].id), true);
  assert.equal(isSystemAdminUser(db, db.users[1].id), false);
});

test('getProjectScheduleEnd uses current date or fallback instead of hardcoded 2026-12-01', () => {
  assert.equal(getProjectScheduleEnd([]), getTodayISODate());
  assert.equal(getProjectScheduleEnd([], '2025-05-10'), '2025-05-10');
});

test('zero-dependency readXlsxFirstSheetRows reads Schedule of Rates rows from real XLSX archive', () => {
  const xlsxBuf = buildMinimalXlsxBuffer([
    ['کد', 'شرح', 'واحد', 'نرخ', 'دامنه', 'رشته'],
    ['ARCH-01', 'دیوارچینی بلوک سبک', 'مترمربع', '4500000', 'اجرا', 'معماری'],
    ['STR-02', 'بتن‌ریزی فونداسیون', 'مترمکعب', '32000000', 'اجرا', 'عمران'],
  ]);
  const rows = readXlsxFirstSheetRows(xlsxBuf);
  assert.equal(rows.length, 3);
  assert.equal(rows[1].cells[0], 'ARCH-01');
  assert.equal(rows[1].cells[2], 'مترمربع');
  assert.equal(rows[2].cells[3], '32000000');
});

test('checkAuthRateLimit persists counters to disk across calls', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jw-rate-'));
  const storePath = path.join(tmpDir, 'rate-limits.json');
  const now = 1_750_000_000_000;
  for (let i = 0; i < 25; i++) {
    const res = checkAuthRateLimit('login:direct:tester', { storePath, nowMs: now });
    assert.equal(res.allowed, true);
  }
  const blocked = checkAuthRateLimit('login:direct:tester', { storePath, nowMs: now + 1000 });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec > 0);
  // Persisted file exists and blocks even on a fresh read
  assert.equal(fs.existsSync(storePath), true);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});


