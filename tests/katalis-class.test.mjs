import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseRosterCsv, parseBlocked } from '../src/lib/katalis-roster-parse.ts'
test('kelas resmi opsional dan tidak disamakan dengan kelompok praktikum', () => {
  const read = c => parseRosterCsv(`NIS,NAMA,KELAS\n123456,Siswa Contoh,${c}`)
  assert.equal(read('xiii-a').students[0].schoolClass, 'XIII A')
  assert.equal(read('').students[0].schoolClass, undefined)
  assert.ok(parseBlocked(read('X-A1').report))
})
