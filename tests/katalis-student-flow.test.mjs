import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { Pool } from 'pg';

registerHooks({ resolve(specifier, context, next) {
  if (specifier === './katalis-local' || specifier === './katalis-student-access') {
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

test('only the exact registered and enabled NIS starts a session, even with a legacy password', async t => {
  const pool = studentPool(config);
  const nis = `0${Date.now()}`;
  const disabledNis = `1${Date.now()}`;
  const unknownNis = `2${Date.now()}`;
  const nisDigest = studentDigest(key, 'nis', nis);
  const disabledDigest = studentDigest(key, 'nis', disabledNis);
  const oldPassword = '654321';
  const salt = randomBytes(16);
  const hash = scryptSync(oldPassword, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const legacySession = randomBytes(32).toString('hex');

  t.after(async () => {
    await admin.query('DELETE FROM katalis_private.student WHERE nis_digest IN ($1, $2)', [nisDigest, disabledDigest]);
    await admin.end();
    await pool.end();
  });
  const { rows: [{ id }] } = await admin.query(
    'INSERT INTO katalis_private.student (nis_digest, password_hash) VALUES ($1, $2) RETURNING id',
    [nisDigest, `${salt.toString('hex')}:${hash.toString('hex')}`]);
  await admin.query('INSERT INTO katalis_private.student (nis_digest, enabled) VALUES ($1, false)', [disabledDigest]);
  await admin.query('INSERT INTO katalis_private.session (digest, student_id) VALUES ($1, $2)',
    [studentDigest(key, 'session', legacySession), id]);

  for (const [username, password] of [[nis, oldPassword], [nis, nis.slice(1)], [nis, `${nis}\n`], [Number(nis), Number(nis)],
    [disabledNis, disabledNis], [unknownNis, unknownNis]]) {
    assert.deepEqual(await studentOperation(pool, config, {
      action: 'login', nis: username, password, ip: '127.0.0.1',
    }), { status: 'invalid' });
  }
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: legacySession }), { status: 'invalid' });
  const deniedSessions = await admin.query('SELECT digest FROM katalis_private.session WHERE student_id = $1', [id]);
  assert.deepEqual(deniedSessions.rows, [{ digest: studentDigest(key, 'session', legacySession) }]);
  const login = await studentOperation(pool, config, { action: 'login', nis, password: nis, ip: '127.0.0.1' });
  assert.equal(login.status, 'ok');
  assert.deepEqual(await studentOperation(pool, config, {
    action: 'change', session: login.session, currentPassword: nis, newPassword: '111111',
  }), { status: 'invalid' });
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: login.session }), { status: 'ok' });
  await admin.query('UPDATE katalis_private.student SET official_name = $2 WHERE id = $1', [id, 'Siswa Uji']);
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: login.session }), {
    status: 'ok', officialName: 'Siswa Uji',
  });
  assert.deepEqual(await studentOperation(pool, config, { action: 'logout', session: login.session }), { status: 'ok' });
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: login.session }), { status: 'invalid' });
  const again = await studentOperation(pool, config, { action: 'login', nis, password: nis, ip: '127.0.0.1' });
  assert.equal(again.status, 'ok');
  const expired = await studentOperation(pool, config, { action: 'login', nis, password: nis, ip: '127.0.0.1' });
  assert.equal(expired.status, 'ok');
  await admin.query('UPDATE katalis_private.session SET expires_at = now() WHERE digest = $1',
    [studentDigest(key, 'nis-session', expired.session)]);
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: expired.session }), { status: 'invalid' });
  await admin.query('UPDATE katalis_private.student SET enabled = false WHERE id = $1', [id]);
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: again.session }), { status: 'invalid' });
});
