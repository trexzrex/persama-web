import test from 'node:test';
import assert from 'node:assert/strict';
import { maskedContact, contactsCsv } from '../src/lib/katalis-contacts.ts';

test('directory shows only four digits across formatting boundaries', () => {
  assert.equal(maskedContact('+62 800-123-45'), '•••• 2345');
  assert.equal(maskedContact(null), null);
});
test('spreadsheet contacts remain text and contain no extra columns', () => {
  assert.equal(contactsCsv([{ name: ' ="A,B"', phone: '+62 800-123-45' }]),
    `\uFEFFNama,Telepon\r\n"'=""A,B""","'+6280012345"\r\n`);
});
