import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseByteRangeHeader } from './httpRange';
import { MultipartUploadError, parseMultipartStream } from './multipartStream';
import {
  DEFAULT_CHAT_PAGE_LIMIT,
  encodeChatCursor,
  mergeChatMessages,
  sliceChatChannelMessages,
} from './chatPagination';
import { readDatabaseFromFile } from './db';
import { checkAuthRateLimit } from './auth';
import type { ChatMessage } from './types';

function buildMultipartBody(
  boundary: string,
  fields: Record<string, string>,
  file?: { fieldName: string; fileName: string; mimeType: string; content: Buffer }
): Buffer {
  const parts: Buffer[] = [];
  for (const [key, val] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${val}\r\n`
      )
    );
  }
  if (file) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldName}"; filename="${file.fileName}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`
      )
    );
    parts.push(file.content);
    parts.push(Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return Buffer.concat(parts);
}

function makeChunkedStream(buf: Buffer, chunkSize: number, failAfterBytes?: number): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (failAfterBytes !== undefined && offset >= failAfterBytes) {
        controller.error(new Error('Simulated mid-upload client disconnect'));
        return;
      }
      if (offset >= buf.length) {
        controller.close();
        return;
      }
      const end = Math.min(offset + chunkSize, buf.length);
      controller.enqueue(new Uint8Array(buf.subarray(offset, end)));
      offset = end;
    },
  });
}

function runTsxWorker(script: string): Promise<{ code: number; stdout: string; stderr: string }> {
  const tsxLoader = require.resolve('tsx');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', tsxLoader, '-e', script], {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

// =============================================================================
// #2 — HTTP Byte-Range Header Parsing (including suffix bytes=-N)
// =============================================================================

test('parseByteRangeHeader handles full, explicit, open-ended, suffix (-N), and 416 cases', () => {
  assert.deepEqual(parseByteRangeHeader(null, 100), { ok: 'ignore' });
  assert.deepEqual(parseByteRangeHeader('', 100), { ok: 'ignore' });

  // Explicit bytes=0-9
  const r1 = parseByteRangeHeader('bytes=0-9', 100);
  assert.equal(r1.ok, true);
  if (r1.ok === true) {
    assert.equal(r1.start, 0);
    assert.equal(r1.end, 9);
    assert.equal(r1.length, 10);
    assert.equal(r1.contentRange, 'bytes 0-9/100');
  }

  // Open-ended bytes=90-
  const r2 = parseByteRangeHeader('bytes=90-', 100);
  assert.equal(r2.ok, true);
  if (r2.ok === true) {
    assert.equal(r2.start, 90);
    assert.equal(r2.end, 99);
    assert.equal(r2.length, 10);
    assert.equal(r2.contentRange, 'bytes 90-99/100');
  }

  // Suffix bytes=-10 => exact last 10 bytes (90..99)
  const r3 = parseByteRangeHeader('bytes=-10', 100);
  assert.equal(r3.ok, true);
  if (r3.ok === true) {
    assert.equal(r3.start, 90);
    assert.equal(r3.end, 99);
    assert.equal(r3.length, 10);
    assert.equal(r3.contentRange, 'bytes 90-99/100');
  }

  // Suffix larger than file => clamped to entire file (0..99)
  const r4 = parseByteRangeHeader('bytes=-500', 100);
  assert.equal(r4.ok, true);
  if (r4.ok === true) {
    assert.equal(r4.start, 0);
    assert.equal(r4.end, 99);
    assert.equal(r4.length, 100);
    assert.equal(r4.contentRange, 'bytes 0-99/100');
  }

  // Out-of-range & invalid specs => 416
  for (const invalid of ['bytes=100-', 'bytes=150-200', 'bytes=20-10', 'bytes=-0', 'bytes=-', 'bytes=abc', 'bytes=0-1,2-3']) {
    const res = parseByteRangeHeader(invalid, 100);
    assert.equal(res.ok, false, `Expected 416 for ${invalid}`);
    if (res.ok === false) {
      assert.equal(res.status, 416);
      assert.equal(res.contentRange, 'bytes */100');
    }
  }

  // Empty file => 416
  const emptyRes = parseByteRangeHeader('bytes=-10', 0);
  assert.equal(emptyRes.ok, false);
  if (emptyRes.ok === false) {
    assert.equal(emptyRes.status, 416);
    assert.equal(emptyRes.contentRange, 'bytes */0');
  }
});

// =============================================================================
// #4 — Streaming Multipart Uploads (bounded limits + disconnect cleanup)
// =============================================================================

test('parseMultipartStream streams files across tiny chunks, computes sha256, and cleans up', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jw-mp-ok-'));
  try {
    const boundary = '----JointworkBoundaryTest123';
    const payload = crypto.randomBytes(1024);
    const expectedHash = crypto.createHash('sha256').update(payload).digest('hex');
    const body = buildMultipartBody(
      boundary,
      { projectId: 'prj_1', note: 'توضیح فارسی' },
      { fieldName: 'file', fileName: 'drawing.pdf', mimeType: 'application/pdf', content: payload }
    );

    const parsed = await parseMultipartStream(
      {
        headers: new Headers({ 'content-type': `multipart/form-data; boundary=${boundary}` }),
        body: makeChunkedStream(body, 7), // tiny 7-byte chunks split every boundary & header!
      },
      { maxFileBytes: 1024, tempDir, computeSha256: true }
    );

    assert.equal(parsed.fields.projectId, 'prj_1');
    assert.equal(parsed.fields.note, 'توضیح فارسی');
    const f = parsed.getFile('file');
    assert.ok(f);
    assert.equal(f.sizeBytes, 1024);
    assert.equal(f.sha256, expectedHash);
    assert.deepEqual(fs.readFileSync(f.tempPath), payload);

    parsed.cleanup();
    assert.equal(fs.readdirSync(tempDir).length, 0);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('parseMultipartStream enforces in-flight 413 limit independent of Content-Length and deletes temp files', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jw-mp-limit-'));
  try {
    const boundary = '----JointworkBoundaryLimit';
    const payload = crypto.randomBytes(1025); // 1 byte over limit
    const body = buildMultipartBody(
      boundary,
      { projectId: 'prj_1' },
      { fieldName: 'file', fileName: 'oversize.bin', mimeType: 'application/octet-stream', content: payload }
    );

    await assert.rejects(
      () =>
        parseMultipartStream(
          {
            headers: new Headers({
              'content-type': `multipart/form-data; boundary=${boundary}`,
              'content-length': '10', // forged tiny Content-Length must be ignored!
            }),
            body: makeChunkedStream(body, 64),
          },
          { maxFileBytes: 1024, tempDir }
        ),
      (err: unknown) =>
        err instanceof MultipartUploadError && err.code === 'LIMIT_EXCEEDED' && err.httpStatus === 413
    );

    assert.equal(fs.readdirSync(tempDir).length, 0, 'Temp directory must have 0 leftover files after 413');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('parseMultipartStream cleans up temp files on mid-upload client disconnect or truncated stream', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jw-mp-abort-'));
  try {
    const boundary = '----JointworkBoundaryAbort';
    const payload = crypto.randomBytes(4096);
    const body = buildMultipartBody(
      boundary,
      { projectId: 'prj_1' },
      { fieldName: 'file', fileName: 'cut.wav', mimeType: 'audio/wav', content: payload }
    );

    // 1. Stream error mid-transfer
    await assert.rejects(
      () =>
        parseMultipartStream(
          {
            headers: new Headers({ 'content-type': `multipart/form-data; boundary=${boundary}` }),
            body: makeChunkedStream(body, 128, 1024),
          },
          { maxFileBytes: 10 * 1024, tempDir }
        ),
      (err: unknown) => err instanceof MultipartUploadError && err.code === 'ABORTED'
    );
    assert.equal(fs.readdirSync(tempDir).length, 0, 'Temp dir must be empty after mid-upload disconnect');

    // 2. Truncated stream (EOF without closing boundary)
    const truncated = body.subarray(0, Math.floor(body.length / 2));
    await assert.rejects(
      () =>
        parseMultipartStream(
          {
            headers: new Headers({ 'content-type': `multipart/form-data; boundary=${boundary}` }),
            body: makeChunkedStream(truncated, 128),
          },
          { maxFileBytes: 10 * 1024, tempDir }
        ),
      (err: unknown) => err instanceof MultipartUploadError && err.code === 'ABORTED'
    );
    assert.equal(fs.readdirSync(tempDir).length, 0, 'Temp dir must be empty after truncated upload');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

// =============================================================================
// #5 — Chat Cursor Pagination & Incremental Sync
// =============================================================================

test('chatPagination slices initial 30, paginates older without gaps/dupes, and syncs incrementally', () => {
  const baseMs = Date.parse('2026-12-10T08:00:00.000Z');
  const all: ChatMessage[] = [];
  for (let i = 0; i < 75; i++) {
    // Give messages 20..29 the EXACT same millisecond timestamp to prove composite cursor tie-breaking!
    const ts = i >= 20 && i < 30 ? new Date(baseMs + 20_000).toISOString() : new Date(baseMs + i * 1000).toISOString();
    all.push({
      id: `msg_${String(i).padStart(3, '0')}`,
      channelId: 'ch_1',
      projectId: 'prj_1',
      senderId: i % 2 === 0 ? 'u1' : 'u2',
      kind: 'text',
      text: `پیام شماره ${i}`,
      createdAt: ts,
    });
  }

  // Initial load: latest 30 (45..74)
  const page1 = sliceChatChannelMessages(all, { limit: DEFAULT_CHAT_PAGE_LIMIT });
  assert.equal(page1.messages.length, 30);
  assert.equal(page1.hasMoreOlder, true);
  assert.equal(page1.messages[0].id, 'msg_045');
  assert.equal(page1.messages[29].id, 'msg_074');

  // Load older page 2 (15..44 — spans right across the 10 identical-timestamp messages 20..29!)
  const page2 = sliceChatChannelMessages(all, { limit: 30, before: page1.oldestCursor });
  assert.equal(page2.messages.length, 30);
  assert.equal(page2.hasMoreOlder, true);
  assert.equal(page2.messages[0].id, 'msg_015');
  assert.equal(page2.messages[29].id, 'msg_044');

  // Load older page 3 (0..14)
  const page3 = sliceChatChannelMessages(all, { limit: 30, before: page2.oldestCursor });
  assert.equal(page3.messages.length, 15);
  assert.equal(page3.hasMoreOlder, false);
  assert.equal(page3.messages[0].id, 'msg_000');
  assert.equal(page3.messages[14].id, 'msg_014');

  // Merge all pages -> exact 75 unique messages in stable ascending order
  let merged = mergeChatMessages([], page1.messages);
  merged = mergeChatMessages(merged, page2.messages);
  merged = mergeChatMessages(merged, page3.messages);
  assert.equal(merged.length, 75);
  assert.deepEqual(
    merged.map((m) => m.id),
    all.map((m) => m.id)
  );

  // Incremental sync (`after`) with 2 new messages (one same ms as newest!)
  const newestCursor = encodeChatCursor(merged[merged.length - 1]);
  const msg75: ChatMessage = {
    id: 'msg_075',
    channelId: 'ch_1',
    projectId: 'prj_1',
    senderId: 'u2',
    kind: 'text',
    text: 'پیام جدید ۷۵',
    createdAt: merged[merged.length - 1].createdAt, // exact same ms!
  };
  const msg76: ChatMessage = {
    id: 'msg_076',
    channelId: 'ch_1',
    projectId: 'prj_1',
    senderId: 'u1',
    kind: 'text',
    text: 'پیام جدید ۷۶',
    createdAt: new Date(baseMs + 90_000).toISOString(),
  };
  const updatedAll = [...all, msg75, msg76];
  const delta = sliceChatChannelMessages(updatedAll, { after: newestCursor, limit: 100 });
  assert.deepEqual(
    delta.messages.map((m) => m.id),
    ['msg_075', 'msg_076']
  );

  // Merging delta twice produces zero duplicates and preserves all 77 messages
  const final1 = mergeChatMessages(merged, delta.messages);
  const final2 = mergeChatMessages(final1, delta.messages);
  assert.equal(final2.length, 77);
  assert.equal(final2[75].id, 'msg_075');
  assert.equal(final2[76].id, 'msg_076');
});

// =============================================================================
// #6 — Cross-Process Write Coordination (DB Migration + Rate-Limit Locking)
// =============================================================================

test('concurrent cross-process legacy DB migration and normal write preserve both changes + corrupt safety', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jw-xproc-db-'));
  const dbPath = path.join(dir, 'db.json');
  const uploadsDir = path.join(dir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });

  try {
    // Write a legacy v1 DB where user has legacy isFinanceReviewer=true
    const legacyDb = {
      schemaVersion: 1,
      users: [
        {
          id: 'usr_legacy_1',
          fullName: 'کارفرمای قدیمی',
          username: 'legacy_owner',
          passwordHash: 'pbkdf2$100000$abcd$ef01',
          email: 'legacy@example.com',
          jobTitle: 'کارفرما',
          primaryDiscipline: 'management',
          avatarInitials: 'کق',
          avatarBg: '#0E7C7B',
          isFinanceReviewer: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      projects: [],
    };
    fs.writeFileSync(dbPath, JSON.stringify(legacyDb, null, 2), 'utf8');

    const workerA = `
      import { readDatabaseFromFile } from './lib/db';
      const db = readDatabaseFromFile(${JSON.stringify(dbPath)}, ${JSON.stringify(uploadsDir)});
      console.log(JSON.stringify({ schemaVersion: db.schemaVersion, fin: db.users[0]?.isFinanceReviewer }));
    `;
    const workerB = `
      import { mutateDatabaseAtPath } from './lib/db';
      (async () => {
        await mutateDatabaseAtPath(${JSON.stringify(dbPath)}, (db) => {
          db.projects.push({
            id: 'prj_concurrent_b',
            title: 'پروژه هم‌زمان',
            code: 'CON-1',
            location: 'تهران',
            status: 'active',
            progressPercent: 0,
            startDate: '2026-12-10',
            endDate: '2027-01-10',
            createdBy: 'usr_legacy_1',
            createdAt: '2026-12-10T10:00:00.000Z',
          });
        }, ${JSON.stringify(uploadsDir)});
        console.log('MUTATED_OK');
      })().catch((e) => { console.error(e); process.exit(1); });
    `;

    // Spawn both OS processes simultaneously!
    const [resA, resB] = await Promise.all([runTsxWorker(workerA), runTsxWorker(workerB)]);
    assert.equal(resA.code, 0, `Worker A failed: ${resA.stderr}`);
    assert.equal(resB.code, 0, `Worker B failed: ${resB.stderr}`);

    // Final DB must contain BOTH the v2 migration (isFinanceReviewer=false) AND Process B's project!
    const finalDb = readDatabaseFromFile(dbPath, uploadsDir);
    assert.equal(finalDb.schemaVersion, 2);
    assert.equal(finalDb.users[0]?.isFinanceReviewer, false);
    assert.ok(
      finalDb.projects.some((p) => p.id === 'prj_concurrent_b'),
      'Concurrent write from Process B must not be lost during migration!'
    );

    // Idempotency: reading again keeps exact same state
    const secondRead = readDatabaseFromFile(dbPath, uploadsDir);
    assert.equal(secondRead.schemaVersion, 2);
    assert.equal(secondRead.projects.length, finalDb.projects.length);

    // Corrupt DB file must NEVER be silently overwritten
    const corruptPath = path.join(dir, 'corrupt-db.json');
    const corruptContent = '{ this is broken json !!!';
    fs.writeFileSync(corruptPath, corruptContent, 'utf8');
    assert.throws(() => readDatabaseFromFile(corruptPath, uploadsDir));
    assert.equal(fs.readFileSync(corruptPath, 'utf8'), corruptContent, 'Corrupt DB file must remain untouched on disk');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('cross-process checkAuthRateLimit serializes read-increment-write with zero lost counts', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jw-xproc-rl-'));
  const storePath = path.join(dir, 'rate-limits.json');
  const key = 'login:parallel-user';

  try {
    const workerScript = `
      import { checkAuthRateLimit } from './lib/auth';
      for (let i = 0; i < 5; i++) {
        const res = checkAuthRateLimit(${JSON.stringify(key)}, { storePath: ${JSON.stringify(storePath)} });
        if (!res.allowed) throw new Error('Unexpected block at i=' + i);
      }
      console.log('DONE_5');
    `;

    // 4 concurrent processes x 5 increments = 20 exact increments
    const results = await Promise.all([
      runTsxWorker(workerScript),
      runTsxWorker(workerScript),
      runTsxWorker(workerScript),
      runTsxWorker(workerScript),
    ]);
    for (const r of results) {
      assert.equal(r.code, 0, `Rate-limit worker failed: ${r.stderr}`);
    }

    const persisted = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Record<string, { count: number }>;
    assert.equal(persisted[key]?.count, 20, 'All 20 concurrent cross-process increments must be preserved');

    // Push to limit (25) then verify 26th is blocked
    for (let i = 0; i < 5; i++) {
      assert.equal(checkAuthRateLimit(key, { storePath }).allowed, true);
    }
    const blocked = checkAuthRateLimit(key, { storePath });
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSec > 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
