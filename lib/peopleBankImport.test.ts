import assert from 'node:assert/strict';
import test from 'node:test';
import roster from './data/people-roster.fa.json';
import { importPeopleBank, previewPeopleBankImport, readPeopleBankWorkbook } from './peopleBankImport';
import { buildMinimalXlsxBuffer } from './xlsxReader';
import type { User } from './types';

test('the Jointwork roster preserves all 203 assignments in 201 contact profiles on repeated imports', () => {
  const db = { users: [] as User[] };
  const actor = 'manager';
  const preview = previewPeopleBankImport(db, actor, roster);
  assert.equal(preview.newPeople, 201);
  assert.equal(preview.rows, 203);
  assert.deepEqual(importPeopleBank(db, actor, roster), { rows: 203, created: 201, skipped: 0 });
  assert.equal(new Set(db.users.map(user => user.id)).size, 201);
  assert.equal(db.users.reduce((total, user) => total + user.peopleBankPositions!.length, 0), 203);
  assert.ok(db.users.every(user => !user.email && !user.passwordHash && !user.isSystemAdmin && user.createdByUserId === actor));
  assert.deepEqual(importPeopleBank(db, actor, roster), { rows: 203, created: 0, skipped: 201 });
});

test('XLSX reads the roster headers below a title and validates rows before import', () => {
  const header = ['', 'ردیف', 'بخش', 'واحد', 'عنوان سمت', 'نام فرضی', 'شرح وظایف اصلی', 'خروجی مورد انتظار'];
  const buf = buildMinimalXlsxBuffer([
    ['شرح وظایف جوین‌ورک'], ['شامل نام‌های فرضی'], header,
    ['', '1', 'اجرا', 'برق', 'ناظر برق', 'نام نمونه', 'بازدید', 'گزارش'],
    ['', '2', 'اجرا', 'برق', 'مهندس برق', 'نام نمونه', 'بررسی', 'فرم بررسی'],
  ]);
  const data = readPeopleBankWorkbook(buf);
  assert.equal(data.length, 2);
  assert.deepEqual(data[0], {
    fullName: 'نام نمونه', title: 'ناظر برق', group: 'اجرا', unit: 'برق', duties: 'بازدید', outcome: 'گزارش',
  });
  assert.equal(previewPeopleBankImport({ users: [] }, 'manager', data).newPeople, 1);
  assert.throws(() => readPeopleBankWorkbook(buildMinimalXlsxBuffer([header, ['', '1', '', '', 'ناظر برق']])), /ردیف 2/);
});
