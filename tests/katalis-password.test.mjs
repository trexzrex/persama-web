import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';

const { hashPassword, isNewPassword, usesPassword, verifyPassword, PASSWORD_MAX, PASSWORD_MIN } =
  await import('../src/lib/katalis-password.ts');

test('a new password is stored only as a salted scrypt hash', () => {
  const first = hashPassword('SandiSiswa123');
  const second = hashPassword('SandiSiswa123');
  assert.match(first, /^scrypt\$32768\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(first, second, 'each hash uses a fresh salt');
  assert.equal(first.includes('SandiSiswa123'), false);
  assert.equal(verifyPassword(first, '000101', 'SandiSiswa123'), true);
  assert.equal(verifyPassword(first, '000101', 'SandiSiswa124'), false);
  assert.equal(verifyPassword(first, '000101', ''), false);
});

test('accounts without a password, or with a retired hash, still sign in with the NIS', () => {
  const nis = '000101';
  assert.equal(verifyPassword(null, nis, nis), true);
  assert.equal(verifyPassword(undefined, nis, nis), true);
  assert.equal(verifyPassword('', nis, nis), true);
  assert.equal(verifyPassword(null, nis, '000102'), false);
  const retired = `${randomBytes(16).toString('hex')}:${randomBytes(32).toString('hex')}`;
  assert.equal(verifyPassword(retired, nis, nis), true);
  assert.equal(verifyPassword(retired, nis, 'sandi-lama'), false);
  assert.equal(usesPassword(retired), false);
  assert.equal(usesPassword(null), false);
  assert.equal(usesPassword(hashPassword('SandiSiswa123')), true);
});

test('malformed or tampered hashes fail closed', () => {
  const nis = '000101';
  for (const stored of [
    'scrypt$', 'scrypt$32768$8$1$deadbeef$deadbeef', 'bcrypt$whatever',
    'scrypt$16384$8$1$' + 'a'.repeat(32) + '$' + 'b'.repeat(128),
    'scrypt$32768$8$1$' + 'a'.repeat(32) + '$' + 'b'.repeat(127),
  ]) {
    assert.equal(verifyPassword(stored, nis, nis), false, stored);
  }
});

test('new password rules match the account form', () => {
  assert.equal(PASSWORD_MIN, 8);
  assert.equal(PASSWORD_MAX, 72);
  for (const value of ['1234567', '', 'x'.repeat(73), 'sandi\nbaru', 12345678, null, undefined, {}]) {
    assert.equal(isNewPassword(value), false, String(value));
  }
  for (const value of ['12345678', 'sandi baru', 'x'.repeat(72), 'SandiSiswa123']) {
    assert.equal(isNewPassword(value), true, value);
  }
});
