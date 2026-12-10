import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSeedDatabase } from './seed';
import { getAccessibleProjects } from './rbac';
import {
  sanitizeUserForPeer,
  signSessionToken,
  verifySessionToken,
  verifySessionTokenPayload,
} from './auth';
import { readDatabaseFromFile } from './db';
import { reviewReportAction, submitReportForReview } from './approvals';
import { isValidISODate } from './jalali';
import { AIProviderError, transcribeAudioWithGemini } from './ai';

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
