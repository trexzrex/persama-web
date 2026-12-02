import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { Pool } from 'pg';

registerHooks({ resolve(specifier, context, next) {
  if (specifier === './katalis-student-access' || specifier === '../src/lib/katalis-student-access') {
    return next(`${specifier}.ts`, context);
  }
  return next(specifier, context);
} });

const token = randomBytes(32).toString('hex');
const key = randomBytes(32).toString('hex');
const { studentConfig, studentDigest } = await import('../src/lib/katalis-student-access.ts');
const { studentOperation, studentPool } = await import('../src/lib/katalis-student-store.ts');

const config = studentConfig({
  NODE_ENV: 'development', KATALIS_LOCAL_STUDENT: '1',
  DATABASE_URI: 'postgresql://katalis_fixture@127.0.0.1:55431/katalis_student_test?sslmode=disable',
  KATALIS_STUDENT_TOKEN: token, KATALIS_STUDENT_KEY: key,
});
assert.ok(config, 'fixture configuration must be available');
const admin = new Pool({ connectionString: config.databaseUri, ssl: false });

test('an account is usable at once and forces a password change on first sign-in', async t => {
  const pool = studentPool(config);
  const nis = `${Date.now()}`.slice(-10) + `${randomBytes(2).readUInt16BE(0)}`.padStart(5, '0');
  const nisDigest = studentDigest(key, 'nis', nis);
  const newPassword = `rahasia-${randomBytes(8).toString('hex')}`;
  const secondPassword = `lain-${randomBytes(8).toString('hex')}`;

  await admin.query('DELETE FROM katalis_private.student WHERE nis_digest = $1', [nisDigest]);
  await admin.query('INSERT INTO katalis_private.student (nis_digest) VALUES ($1)', [nisDigest]);
  t.after(async () => {
    await admin.query('DELETE FROM katalis_private.student WHERE nis_digest = $1', [nisDigest]);
    await admin.end();
    await pool.end();
  });

  assert.deepEqual(await studentOperation(pool, config, { action: 'login', nis, password: 'salah', ip: '127.0.0.1' }),
    { status: 'invalid' });

  const first = await studentOperation(pool, config, { action: 'login', nis, password: nis, ip: '127.0.0.1' });
  assert.equal(first.status, 'ok');
  assert.equal(first.mustChange, true);

  const session = await studentOperation(pool, config, { action: 'session', session: first.session });
  assert.deepEqual(session, { status: 'ok', mustChange: true });

  assert.deepEqual(await studentOperation(pool, config, { action: 'change', session: first.session, newPassword }),
    { status: 'ok' });

  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: first.session }), { status: 'invalid' });
  assert.deepEqual(await studentOperation(pool, config, { action: 'login', nis, password: nis, ip: '127.0.0.1' }),
    { status: 'invalid' });

  const normal = await studentOperation(pool, config, { action: 'login', nis, password: newPassword, ip: '127.0.0.1' });
  assert.equal(normal.status, 'ok');
  assert.equal(normal.mustChange, false);

  assert.deepEqual(await studentOperation(pool, config, {
    action: 'change', session: normal.session, currentPassword: newPassword, newPassword: secondPassword,
  }), { status: 'ok' });
  const second = await studentOperation(pool, config, { action: 'login', nis, password: secondPassword, ip: '127.0.0.1' });
  assert.equal(second.status, 'ok');
  assert.equal(second.mustChange, false);
});
