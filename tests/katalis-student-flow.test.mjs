import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { Pool } from 'pg';

registerHooks({ resolve(specifier, context, next) {
  if (specifier === './katalis-local' || specifier === './katalis-student-access' || specifier === './katalis-password') {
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

test('NIS signs in until the student sets a password; changes revoke other sessions', async t => {
  const pool = studentPool(config);
  const nis = `0${Date.now()}`;
  const disabledNis = `1${Date.now()}`;
  const unknownNis = `2${Date.now()}`;
  const nisDigest = studentDigest(key, 'nis', nis);
  const disabledDigest = studentDigest(key, 'nis', disabledNis);
  const salt = randomBytes(16);
  const retiredHash = `${salt.toString('hex')}:${scryptSync('654321', salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex')}`;
  const legacySession = randomBytes(32).toString('hex');

  t.after(async () => {
    await admin.query('DELETE FROM katalis_private.student WHERE nis_digest IN ($1, $2)', [nisDigest, disabledDigest]);
    await admin.end();
    await pool.end();
  });
  const { rows: [{ id }] } = await admin.query(
    'INSERT INTO katalis_private.student (nis_digest, password_hash) VALUES ($1, $2) RETURNING id',
    [nisDigest, retiredHash]);
  await admin.query('INSERT INTO katalis_private.student (nis_digest, enabled) VALUES ($1, false)', [disabledDigest]);
  await admin.query('INSERT INTO katalis_private.session (digest, student_id) VALUES ($1, $2)',
    [studentDigest(key, 'session', legacySession), id]);

  // A retired hash is ignored: the NIS remains the credential until a change.
  for (const [username, password] of [[nis, '654321'], [nis, nis.slice(1)], [nis, `${nis}\n`], [Number(nis), Number(nis)],
    [disabledNis, disabledNis], [unknownNis, unknownNis]]) {
    assert.deepEqual(await studentOperation(pool, config, {
      action: 'login', nis: username, password, ip: '127.0.0.1',
    }), { status: 'invalid' });
  }
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: legacySession }), { status: 'invalid' });

  const first = await studentOperation(pool, config, { action: 'login', nis, password: nis, ip: '127.0.0.1' });
  assert.equal(first.status, 'ok');
  const other = await studentOperation(pool, config, { action: 'login', nis, password: nis, ip: '127.0.0.1' });
  assert.equal(other.status, 'ok');

  // The retired action stays closed.
  assert.deepEqual(await studentOperation(pool, config, {
    action: 'change', session: first.session, currentPassword: nis, newPassword: '111111',
  }), { status: 'invalid' });
  // Weak or unchanged passwords never replace the NIS.
  assert.deepEqual(await studentOperation(pool, config, {
    action: 'password', session: first.session, current: nis, next: '1234567',
  }), { status: 'invalid-fields' });
  assert.deepEqual(await studentOperation(pool, config, {
    action: 'password', session: first.session, current: '999999', next: 'SandiBaru123',
  }), { status: 'wrong-password' });
  assert.deepEqual(await studentOperation(pool, config, {
    action: 'password', session: first.session, current: nis, next: nis,
  }), { status: 'invalid-fields' });
  assert.deepEqual(await studentOperation(pool, config, {
    action: 'password', session: first.session, current: nis, next: 'SandiBaru123',
  }), { status: 'ok' });

  // The session that changed the password stays; other devices must sign in again.
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: first.session }), { status: 'ok' });
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: other.session }), { status: 'invalid' });
  assert.deepEqual(await studentOperation(pool, config, { action: 'login', nis, password: nis, ip: '127.0.0.1' }),
    { status: 'invalid' });
  const withNew = await studentOperation(pool, config, { action: 'login', nis, password: 'SandiBaru123', ip: '127.0.0.1' });
  assert.equal(withNew.status, 'ok');

  // A second change uses the stored hash, not the NIS.
  assert.deepEqual(await studentOperation(pool, config, {
    action: 'password', session: first.session, current: 'SandiBaru123', next: 'SandiKedua123',
  }), { status: 'ok' });
  assert.deepEqual(await studentOperation(pool, config, { action: 'login', nis, password: 'SandiBaru123', ip: '127.0.0.1' }),
    { status: 'invalid' });
  const second = await studentOperation(pool, config, { action: 'login', nis, password: 'SandiKedua123', ip: '127.0.0.1' });
  assert.equal(second.status, 'ok');

  await admin.query('UPDATE katalis_private.student SET official_name = $2 WHERE id = $1', [id, 'Siswa Uji']);
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: second.session }), {
    status: 'ok', officialName: 'Siswa Uji',
  });
  assert.deepEqual(await studentOperation(pool, config, { action: 'logout', session: second.session }), { status: 'ok' });
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: second.session }), { status: 'invalid' });
  const expired = await studentOperation(pool, config, { action: 'login', nis, password: 'SandiKedua123', ip: '127.0.0.1' });
  assert.equal(expired.status, 'ok');
  await admin.query('UPDATE katalis_private.session SET expires_at = now() WHERE digest = $1',
    [studentDigest(key, 'nis-session', expired.session)]);
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: expired.session }), { status: 'invalid' });
  await admin.query('UPDATE katalis_private.student SET enabled = false WHERE id = $1', [id]);
  assert.deepEqual(await studentOperation(pool, config, { action: 'session', session: withNew.session }), { status: 'invalid' });
});
