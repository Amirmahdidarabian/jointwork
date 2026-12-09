import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  validateUsername,
  validatePassword,
  signSessionToken,
  verifySessionToken,
  sanitizeUser,
} from './auth';
import { createCleanProductionDatabase } from './seed';
import type { User } from './types';

test('hashPassword and verifyPassword use unique scrypt salts and reject wrong passwords', () => {
  const hashA = hashPassword('MyStrongPass!2026');
  const hashB = hashPassword('MyStrongPass!2026');

  assert.ok(hashA.startsWith('scrypt$'));
  assert.notEqual(hashA, hashB, 'Same password must produce distinct salted hashes');
  assert.equal(verifyPassword('MyStrongPass!2026', hashA), true);
  assert.equal(verifyPassword('MyStrongPass!2026', hashB), true);
  assert.equal(verifyPassword('WrongPass!2026', hashA), false);
  assert.equal(verifyPassword('', hashA), false);
  assert.equal(verifyPassword('MyStrongPass!2026', null), false);
  assert.equal(verifyPassword('MyStrongPass!2026', 'invalid-format'), false);
});

test('validateUsername normalizes lowercase and rejects malformed usernames', () => {
  const valid = validateUsername('  Ali_Arch.01  ');
  assert.equal(valid.ok, true);
  if (valid.ok) assert.equal(valid.username, 'ali_arch.01');

  assert.equal(validateUsername('ab').ok, false);
  assert.equal(validateUsername('_starts_underscore').ok, false);
  assert.equal(validateUsername('has space').ok, false);
  assert.equal(validateUsername('فارسی').ok, false);
});

test('validatePassword enforces minimum 8 characters', () => {
  assert.equal(validatePassword('1234567').ok, false);
  assert.equal(validatePassword('12345678').ok, true);
  assert.equal(validatePassword('a'.repeat(129)).ok, false);
});

test('signSessionToken and verifySessionToken detect tampering and expiry', () => {
  const now = 1_750_000_000_000;
  const token = signSessionToken('usr_test_1', now);
  assert.equal(verifySessionToken(token, now + 1000), 'usr_test_1');

  // Tampered payload rejected
  const parts = token.split('.');
  const tampered = `usr_other.${parts[1]}.${parts[2]}`;
  assert.equal(verifySessionToken(tampered, now + 1000), null);

  // Expired after 7 days rejected
  const eightDaysMs = 8 * 24 * 60 * 60 * 1000;
  assert.equal(verifySessionToken(token, now + eightDaysMs), null);
});

test('sanitizeUser strips passwordHash without mutating original object', () => {
  const user: User = {
    id: 'usr_1',
    username: 'ali',
    passwordHash: 'scrypt$salt$secret',
    fullName: 'علی رضایی',
    email: 'ali@jointwork.local',
    phone: '',
    jobTitle: 'مدیر پروژه',
    primaryDiscipline: 'architecture',
    avatarInitials: 'عر',
    avatarColor: '#0E7C7B',
    weeklyCapacityHours: 40,
  };
  const safe = sanitizeUser(user);
  assert.equal('passwordHash' in safe, false);
  assert.equal(safe.username, 'ali');
  assert.equal(user.passwordHash, 'scrypt$salt$secret');
});

test('createCleanProductionDatabase starts with zero demo projects and zero demo users', () => {
  const db = createCleanProductionDatabase();
  assert.equal(db.projects.length, 0);
  assert.equal(db.users.length, 0);
  assert.equal(db.phases.length, 0);
  assert.equal(db.tasks.length, 0);
  assert.equal(db.memberships.length, 0);
  assert.equal(db.files.length, 0);
  assert.ok(db.rubrics.length >= 4, 'Standard engineering discipline rubrics should remain initialized');
  assert.ok(db.aiSettings?.selectedModel, 'Default AI settings should be present');
});
