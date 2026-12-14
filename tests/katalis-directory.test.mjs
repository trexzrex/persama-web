import assert from 'node:assert/strict';
import test from 'node:test';

import { encryptNis, decryptNis, encryptPhone, decryptPhone, isPhone } from '../src/lib/katalis-directory.ts';
import { directoryPage } from '../src/lib/katalis-directory-page.ts';
const key = 'ab'.repeat(32);
const digest = 'cd'.repeat(32);

test('NIS encryption preserves zeroes and rejects ciphertext moved to another account', () => {
  const encrypted = encryptNis(key, digest, '00012');
  assert.notEqual(encrypted, encryptNis(key, digest, '00012'));
  assert.equal(decryptNis(key, digest, encrypted), '00012');
  assert.equal(decryptNis(key, 'ce'.repeat(32), encrypted), null);
  assert.equal(decryptNis(key, digest, `${encrypted.slice(0, -1)}!`), null);
});

test('phone encryption round-trips and rejects values that are not phone numbers', () => {
  const encrypted = encryptPhone(key, digest, '+62 812-3456-7890');
  assert.equal(decryptPhone(key, digest, encrypted), '+62 812-3456-7890');
  assert.equal(decryptPhone(key, 'ce'.repeat(32), encrypted), null);
  assert.equal(isPhone('0812 3456 7890'), true);
  for (const value of ['', '123', '0812\n3456', ' 0812345678', '0812345678901234']) assert.equal(isPhone(value), false);
});

test('directory sorts numerically, preserves legacy accounts and searches by name or NIS', () => {
  const students = ['9007199254740993', null, '010', '2', '9007199254740992']
    .map((nis, index) => ({ id: String(index), nis, name: index === 2 ? 'Siswa Uji' : null, canReset: false }));
  assert.deepEqual(directoryPage(students, '', 1).students.map(row => row.nis),
    ['2', '010', '9007199254740992', '9007199254740993', null]);
  assert.equal(directoryPage(students, 'SISWA uji', 1).total, 1);
  assert.equal(directoryPage(students, '010', 1).total, 1);
});
