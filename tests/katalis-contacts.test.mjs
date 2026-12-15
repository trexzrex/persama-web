import test from 'node:test';
import assert from 'node:assert/strict';
import { maskedContact, contactsCsv } from '../src/lib/katalis-contacts.ts';
import { readSheet } from 'read-excel-file/node';

test('Excel memisahkan nama dan telepon sebagai teks, termasuk nol awal dan kode negara', async () => {
  const { contactsWorkbook } = await import('../src/lib/katalis-contacts.ts');
  const file = await contactsWorkbook([
    { name: 'Contoh, Satu', phone: '0812 0000-1234' },
    { name: '=Contoh', phone: '+62 800-123-45' },
  ]);
  assert.deepEqual(await readSheet(file, 1), [
    ['Nama siswa', 'Nomor telepon'], ['Contoh, Satu', '081200001234'], ['=Contoh', '+6280012345'],
  ]);
});

test('directory shows only four digits across formatting boundaries', () => {
  assert.equal(maskedContact('+62 800-123-45'), '•••• 2345');
  assert.equal(maskedContact(null), null);
});
test('spreadsheet contacts remain text and contain no extra columns', () => {
  assert.equal(contactsCsv([{ name: ' ="A,B"', phone: '+62 800-123-45' }]),
    `\uFEFFNama,Telepon\r\n"'=""A,B""","'+6280012345"\r\n`);
});
