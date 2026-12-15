import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  if (['./katalis-student-access', './katalis-local', './katalis-password', './katalis-directory'].includes(specifier)) {
    return next(`${specifier}.ts`, context);
  }
  return next(specifier, context);
} });

const { studentOperation, aspirationOperation } = await import('../src/lib/katalis-student-store.ts');
const { decryptPhone } = await import('../src/lib/katalis-directory.ts');

const config = { key: 'a'.repeat(64), databaseUri: 'postgresql://fixture/fixture' };
const session = 'b'.repeat(64);
const nisDigest = 'c'.repeat(64);

function fakePool({ sessionActive = true, officialName = null, limited = false } = {}) {
  const calls = [];
  return {
    calls,
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('INSERT INTO katalis_private.throttle')) {
        return { rowCount: limited ? 0 : 1, rows: limited ? [] : [{ attempts: 1 }] };
      }
      if (sql.includes('nis_digest AS "nisDigest"')) {
        return { rowCount: sessionActive ? 1 : 0, rows: sessionActive ? [{ id: 'student-1', nisDigest }] : [] };
      }
      if (sql.includes('official_name AS "officialName"')) {
        return { rowCount: sessionActive ? 1 : 0, rows: sessionActive ? [{ id: 'student-1', officialName }] : [] };
      }
      if (sql.startsWith('UPDATE katalis_private.student SET phone_encrypted')) return { rowCount: 1, rows: [] };
      if (sql.includes('INSERT INTO katalis_private.aspiration')) return { rowCount: 1, rows: [] };
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
}

test('a phone number is stored encrypted and bound to the student NIS', async () => {
  const pool = fakePool();
  assert.deepEqual(await studentOperation(pool, config, { action: 'phone', session, value: '0812 3456 7890' }), { status: 'ok' });
  const update = pool.calls.find(call => call.sql.startsWith('UPDATE katalis_private.student'));
  assert.ok(update, 'phone update runs');
  assert.equal(update.params[0], 'student-1');
  assert.match(update.params[1], /^v1\./);
  assert.equal(decryptPhone(config.key, nisDigest, update.params[1]), '0812 3456 7890');
  assert.equal(decryptPhone(config.key, 'd'.repeat(64), update.params[1]), null);
});

test('confirmed removal writes SQL NULL only for the active student and shares phone limits', async () => {
  const removal = { action: 'remove-phone', session, confirmed: true };
  for (const [options, request, status] of [
    [{}, removal, 'ok'],
    [{}, { ...removal, confirmed: 'true' }, 'invalid-fields'],
    [{ sessionActive: false }, removal, 'invalid'],
    [{ limited: true }, removal, 'limited'],
  ]) {
    const pool = fakePool(options);
    assert.deepEqual(await studentOperation(pool, config, request), { status });
    const writes = pool.calls.filter(call => call.sql.startsWith('UPDATE katalis_private.student'));
    assert.deepEqual(writes.map(call => call.params), status === 'ok' ? [['student-1', null]] : []);
  }
});

test('an unusable phone number never reaches the database', async () => {
  for (const value of [null, undefined, '', '123', '0812\n3456', '+', 81234567890]) {
    const pool = fakePool();
    assert.deepEqual(await studentOperation(pool, config, { action: 'phone', session, value }), { status: 'invalid-fields' });
    assert.equal(pool.calls.length, 0);
  }
});

test('a phone save needs a live session and respects the throttle', async () => {
  const expired = fakePool({ sessionActive: false });
  assert.deepEqual(await studentOperation(expired, config, { action: 'phone', session, value: '0812 3456 7890' }), { status: 'invalid' });
  const throttled = fakePool({ limited: true });
  assert.deepEqual(await studentOperation(throttled, config, { action: 'phone', session, value: '0812 3456 7890' }), { status: 'limited' });
});

test('an anonymous aspiration stores no name at all', async () => {
  const pool = fakePool({ officialName: 'Nama Resmi Contoh' });
  assert.deepEqual(await aspirationOperation(pool, config, { session, identity: 'anonymous', message: '  Saran uji  ' }), { status: 'received' });
  const insert = pool.calls.find(call => call.sql.includes('INSERT INTO katalis_private.aspiration'));
  assert.ok(insert, 'aspiration insert runs');
  assert.deepEqual(insert.params, ['student-1', 'anonymous', null, 'Saran uji']);
});

test('a named aspiration stores only the official roster name', async () => {
  const pool = fakePool({ officialName: 'Nama Resmi Contoh' });
  assert.deepEqual(await aspirationOperation(pool, config, { session, identity: 'named', message: 'Saran uji' }), { status: 'received' });
  const insert = pool.calls.find(call => call.sql.includes('INSERT INTO katalis_private.aspiration'));
  assert.deepEqual(insert.params, ['student-1', 'named', 'Nama Resmi Contoh', 'Saran uji']);
});

test('a named aspiration without a roster name is refused', async () => {
  for (const officialName of [null, '', '   ', 'Nama\nBaru']) {
    const pool = fakePool({ officialName });
    assert.deepEqual(await aspirationOperation(pool, config, { session, identity: 'named', message: 'Saran uji' }), { status: 'name-missing' });
    assert.ok(!pool.calls.some(call => call.sql.includes('INSERT INTO katalis_private.aspiration')));
  }
});

test('an aspiration rejects unknown identities, empty text and oversized text', async () => {
  const bad = [
    { identity: 'anonim', message: 'Saran uji' },
    { identity: undefined, message: 'Saran uji' },
    { identity: 'anonymous', message: '   ' },
    { identity: 'anonymous', message: 42 },
    { identity: 'anonymous', message: 'x'.repeat(2001) },
  ];
  for (const body of bad) {
    const pool = fakePool();
    assert.deepEqual(await aspirationOperation(pool, config, { session, ...body }), { status: 'invalid-fields' });
    assert.equal(pool.calls.length, 0);
  }
  const pool = fakePool();
  assert.deepEqual(await aspirationOperation(pool, config, { session: 'nope', identity: 'anonymous', message: 'Saran uji' }), { status: 'invalid' });
});
