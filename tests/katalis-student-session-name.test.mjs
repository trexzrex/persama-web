import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  if (specifier === './katalis-student-access' || specifier === './katalis-local' || specifier === './katalis-password') {
    return next(`${specifier}.ts`, context);
  }
  return next(specifier, context);
} });

const { studentOperation } = await import('../src/lib/katalis-student-store.ts');

const config = { key: 'a'.repeat(64), databaseUri: 'postgresql://fixture/fixture' };
const session = 'b'.repeat(64);

function fakePool({ rowCount = 1, name = null, nameFails = false } = {}) {
  const calls = [];
  return {
    calls,
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('SELECT 1 FROM katalis_private.session')) return { rowCount, rows: rowCount ? [{}] : [] };
      if (sql.includes('official_name')) {
        if (nameFails) throw new Error('name lookup failed');
        return { rowCount: 1, rows: [{ officialName: name }] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
}

test('a valid session returns the school roster name for display only', async () => {
  const pool = fakePool({ name: 'Siswa Uji' });
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session }), {
    status: 'ok', officialName: 'Siswa Uji',
  });
  assert.match(pool.calls[0].sql, /student\.enabled/);
  assert.match(pool.calls[1].sql, /official_name AS "officialName"/);
  assert.match(pool.calls[1].sql, /SELECT student_id FROM katalis_private\.session/);
  assert.deepEqual(pool.calls[1].params, [pool.calls[0].params[0]]);
});

test('a session without a recorded name keeps the old reply shape', async () => {
  for (const name of [null, '', '   ', 'Nama\nBaru']) {
    const pool = fakePool({ name });
    assert.deepEqual(await studentOperation(pool, config, { action: 'session', session }), { status: 'ok' });
  }
});

test('a failed name lookup still keeps a valid session signed in', async () => {
  const pool = fakePool({ nameFails: true });
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session }), { status: 'ok' });
});

test('an unknown or expired session never receives a name', async () => {
  const pool = fakePool({ rowCount: 0 });
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session }), { status: 'invalid' });
  assert.equal(pool.calls.length, 1);
});
