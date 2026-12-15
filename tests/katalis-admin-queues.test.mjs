import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aspirationPage, splitMessage, boardParams } from '../src/components/admin/aspiration-board.ts';

test('preview preserves whitespace and splits only after 40 complete words', () => {
  const forty = 'kata\n\t'.repeat(39) + 'x'.repeat(500);
  assert.deepEqual(splitMessage(forty), [forty, '']);
  assert.deepEqual(splitMessage(`${forty}  akhir`), [forty, '  akhir']);
});

test('pagination changes only one column and accepts only valid page numbers on return', () => {
  const pages = { baru: 2, dibaca: 3, ditindak: 1 };
  assert.equal(boardParams({ ...pages, dibaca: 4 }).toString(), 'baru=2&dibaca=4');
  for (const bad of ['-1', '1000000', '0', '3&hasil=hapus', ['2'], null]) assert.equal(aspirationPage(bad), 1);
  assert.equal(aspirationPage('12'), 12);
});
