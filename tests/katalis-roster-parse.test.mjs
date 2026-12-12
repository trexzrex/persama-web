import assert from 'node:assert/strict';
import { test } from 'node:test';

const { parseBlocked, parseRosterCsv } = await import('../src/lib/katalis-roster-parse.ts');

test('csv: NIS baru dan nama diambil, duplikat ditolak', () => {
  const csv = [
    'NIS,NAMA',
    '123456,AHMAD DHANI',
    '234567,"ALISHA KHAYLA, ZAFIRAH"',
    '123456,DUP',
    '345678,',
    '12,BAD',
  ].join('\n');
  const { students, report } = parseRosterCsv(csv);
  assert.deepEqual(students.map(s => [s.nis, s.name]), [
    ['123456', 'AHMAD DHANI'],
    ['234567', 'ALISHA KHAYLA, ZAFIRAH'],
  ]);
  assert.equal(report.duplicateNisRows, 1);
  assert.equal(report.malformedStudentRows, 1);
  assert.equal(report.malformedNisRows, 1);
  assert.equal(parseBlocked(report), true);
});

test('csv: header tanpa kolom NIS/NAMA ditolak', () => {
  const { report } = parseRosterCsv('NO,NAMA\n1,AHMAD');
  assert.equal(parseBlocked(report), true);
});

test('csv: delimiter tab dan titik-koma', () => {
  const { students } = parseRosterCsv('NIS\tNAMA\n123456\tBUDI SANTOSO');
  assert.equal(students[0].name, 'BUDI SANTOSO');
  const semi = parseRosterCsv('NIS;NAMA\n123456;BUDI SANTOSO');
  assert.equal(semi.students[0].name, 'BUDI SANTOSO');
});

test('csv: NIS kosong atau nama kosong tidak lolos', () => {
  const { students, report } = parseRosterCsv('NIS,NAMA\n123456,\n,BUDI\n  ,X');
  assert.equal(students.length, 0);
  assert.equal(report.malformedStudentRows, 1);
  assert.equal(report.malformedNisRows, 2);
  assert.equal(parseBlocked(report), true);
});

test('csv: nama dengan karakter kontrol ditolak', () => {
  const { report } = parseRosterCsv('NIS,NAMA\n123456,BUDI\u0007SANTOSO');
  assert.equal(parseBlocked(report), true);
});
