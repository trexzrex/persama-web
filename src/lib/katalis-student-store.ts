import { isIP } from 'node:net';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { DatabaseAdapter } from 'payload';
import { Pool as PgPool } from 'pg';

import { activationReference, type StudentConfig, STUDENT_NIS, STUDENT_PROOF, studentDigest } from './katalis-student-access';

type Pool = DatabaseAdapter['pool'];
const pools = new Map<string, PgPool>();

// One small pool per student database, reused across requests in the same process.
export function studentPool(config: StudentConfig): Pool {
  const existing = pools.get(config.databaseUri);
  if (existing) return existing as unknown as Pool;
  const pool = new PgPool({
    connectionString: config.databaseUri,
    ssl: config.ca ? { ca: config.ca, rejectUnauthorized: true } : false,
    max: 3,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  });
  pool.on('error', () => {});
  pools.set(config.databaseUri, pool);
  return pool as unknown as Pool;
}
const INVALID = { status: 'invalid' } as const;
const OK = { status: 'ok' } as const;
const PASSWORD_MIN = 15;
const PASSWORD_MAX = 128;
const dummyHash = `${'0'.repeat(32)}:${'0'.repeat(64)}`;

type StudentAccount = { id: string; password_hash: string };

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, Buffer.from(salt, 'hex'), 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, result) => error ? reject(error) : resolve(result));
  });
}

function validLength(password: unknown, min: number): password is string {
  return typeof password === 'string' && password.length <= PASSWORD_MAX * 2 &&
    [...password].length >= min && [...password].length <= PASSWORD_MAX;
}

async function makeHash(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt)).toString('hex')}`;
}

async function matchesHash(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await derive(password, salt), Buffer.from(hash, 'hex'));
}

async function underLimit(pool: Pool, bucket: string, limit: number) {
  const { rows } = await pool.query<{ attempts: number }>(
    `INSERT INTO katalis_private.throttle AS throttle (bucket, time_window, attempts)
       VALUES ($1, floor(extract(epoch FROM now()) / 600), 1)
       ON CONFLICT (bucket, time_window) DO UPDATE SET attempts = throttle.attempts + 1
       WHERE throttle.attempts < $2
       RETURNING attempts`, [bucket, limit]);
  return rows.length !== 0;
}

async function expireOldRows(pool: Pool) {
  // Keep the database bounded without depending on a paid scheduled job.
  if (randomBytes(1)[0] >= 4) return;
  await pool.query(`DELETE FROM katalis_private.approval WHERE expires_at <= now();
    DELETE FROM katalis_private.session WHERE expires_at <= now();
    DELETE FROM katalis_private.throttle WHERE time_window < floor(extract(epoch FROM now()) / 600) - 1;`);
}

export async function approveStudent(pool: Pool, config: StudentConfig, officerId: string, nis: string, reference: string) {
  if (!STUDENT_NIS.test(nis) || !/^[a-f0-9]{16}$/.test(reference)) return false;
  if (!await underLimit(pool, studentDigest(config.key, 'officer', officerId), 60)) return false;
  const nisDigest = studentDigest(config.key, 'nis', nis);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM katalis_private.student
       WHERE nis_digest = $1 AND enabled AND password_hash IS NULL FOR UPDATE`, [nisDigest]);
    if (!rows[0]) {
      await client.query('ROLLBACK');
      return false;
    }
    const result = await client.query(
      `INSERT INTO katalis_private.approval AS approval (reference, student_id, approved_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (student_id) DO UPDATE SET reference = excluded.reference,
         approved_by = excluded.approved_by, expires_at = excluded.expires_at`, [reference, rows[0].id, officerId]);
    await client.query('COMMIT');
    return result.rowCount === 1;
  } catch (error) {
    await client.query('ROLLBACK');
    if (typeof error === 'object' && error && 'code' in error && error.code === '23505') return false;
    throw error;
  } finally {
    client.release();
  }
}

async function activation(pool: Pool, config: StudentConfig, body: Record<string, unknown>) {
  const reference = activationReference(body.proof);
  if (!reference) return body.action === 'status' ? { status: 'expired' } : INVALID;
  if (body.action === 'status') {
    const approval = await pool.query(
      `SELECT 1 FROM katalis_private.approval AS approval JOIN katalis_private.student AS student ON student.id = approval.student_id
       WHERE reference = $1 AND expires_at > now() AND student.enabled AND student.password_hash IS NULL`, [reference]);
    return { status: approval.rowCount ? 'approved' : 'waiting' };
  }
  const { nis, initialPassword, newPassword } = body;
  if (typeof nis !== 'string' || !STUDENT_NIS.test(nis) || initialPassword !== nis) return INVALID;
  if (!validLength(newPassword, PASSWORD_MIN) || newPassword.trim() === nis || !newPassword.trim()) return { status: 'password' };
  const nisDigest = studentDigest(config.key, 'nis', nis);
  const { rows } = await pool.query<{ id: string }>(
    `SELECT student.id FROM katalis_private.approval AS approval JOIN katalis_private.student AS student ON student.id = approval.student_id
     WHERE reference = $1 AND expires_at > now() AND student.nis_digest = $2 AND student.enabled AND student.password_hash IS NULL`,
    [reference, nisDigest]);
  if (!rows[0]) return INVALID;
  if (!await underLimit(pool, studentDigest(config.key, 'approval', reference), 8)) return { status: 'limited' };

  const hash = await makeHash(newPassword);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Same lock order as approveStudent. A newer approval cannot race with this claim.
    await client.query('SELECT id FROM katalis_private.student WHERE id = $1 FOR UPDATE', [rows[0].id]);
    if (!activationReference(body.proof)) {
      await client.query('ROLLBACK');
      return INVALID;
    }
    const result = await client.query(
      `UPDATE katalis_private.student AS student SET password_hash = $1
       WHERE student.id = $2 AND enabled AND password_hash IS NULL AND EXISTS (
         SELECT 1 FROM katalis_private.approval WHERE student_id = student.id AND reference = $3 AND expires_at > clock_timestamp()
       )`, [hash, rows[0].id, reference]);
    if (result.rowCount) await client.query('DELETE FROM katalis_private.approval WHERE student_id = $1', [rows[0].id]);
    await client.query('COMMIT');
    return result.rowCount ? OK : INVALID;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function login(pool: Pool, config: StudentConfig, body: Record<string, unknown>) {
  const { nis, password, ip } = body;
  if (typeof nis !== 'string' || !STUDENT_NIS.test(nis) || !validLength(password, PASSWORD_MIN) || password.trim() === nis) return INVALID;
  const nisDigest = studentDigest(config.key, 'nis', nis);
  const address = typeof ip === 'string' && ip.length <= 64 && isIP(ip) ? ip : 'unknown';
  if (!await underLimit(pool, studentDigest(config.key, 'ip', address), 240) ||
      !await underLimit(pool, studentDigest(config.key, 'login', nis), 10)) return { status: 'limited' };
  await expireOldRows(pool);
  const { rows } = await pool.query<StudentAccount>(
    `SELECT id, password_hash FROM katalis_private.student WHERE nis_digest = $1 AND enabled AND password_hash IS NOT NULL`, [nisDigest]);
  const account = rows[0];
  const matched = await matchesHash(password, account?.password_hash ?? dummyHash);
  if (!matched || !account) return INVALID;
  const session = randomBytes(32).toString('hex');
  // Lock the account when issuing a session so a concurrent password change can revoke it.
  const result = await pool.query(
    `WITH account AS (
      SELECT id FROM katalis_private.student WHERE id = $2 AND enabled AND password_hash = $3 FOR UPDATE
    ) INSERT INTO katalis_private.session (digest, student_id) SELECT $1, id FROM account`,
    [studentDigest(config.key, 'session', session), account.id, account.password_hash]);
  return result.rowCount ? { status: 'ok', session } : INVALID;
}

async function changePassword(pool: Pool, config: StudentConfig, digest: string, body: Record<string, unknown>) {
  const { currentPassword, newPassword } = body;
  if (!validLength(currentPassword, PASSWORD_MIN)) return INVALID;
  if (!validLength(newPassword, PASSWORD_MIN) || !newPassword.trim() || currentPassword === newPassword) return { status: 'password' };
  const { rows } = await pool.query<StudentAccount & { nis_digest: string }>(
    `SELECT student.id, student.password_hash, student.nis_digest
     FROM katalis_private.session AS session JOIN katalis_private.student AS student ON student.id = session.student_id
     WHERE session.digest = $1 AND session.expires_at > now() AND student.enabled AND student.password_hash IS NOT NULL`, [digest]);
  const account = rows[0];
  if (!account) return INVALID;
  if (studentDigest(config.key, 'nis', newPassword.trim()) === account.nis_digest) return { status: 'password' };
  if (!await underLimit(pool, studentDigest(config.key, 'password-change', account.id), 8)) return { status: 'limited' };
  if (!await matchesHash(currentPassword, account.password_hash)) return INVALID;
  const hash = await makeHash(newPassword);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM katalis_private.student WHERE id = $1 FOR UPDATE', [account.id]);
    // This lock also orders password changes against sign-out on the same session.
    const session = await client.query('SELECT 1 FROM katalis_private.session WHERE digest = $1 AND expires_at > clock_timestamp() FOR UPDATE', [digest]);
    if (!session.rowCount) {
      await client.query('ROLLBACK');
      return INVALID;
    }
    const result = await client.query(
      'UPDATE katalis_private.student SET password_hash = $1 WHERE id = $2 AND password_hash = $3 AND enabled',
      [hash, account.id, account.password_hash]);
    if (result.rowCount) await client.query('DELETE FROM katalis_private.session WHERE student_id = $1', [account.id]);
    await client.query('COMMIT');
    return result.rowCount ? OK : INVALID;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function studentOperation(pool: Pool, config: StudentConfig, body: Record<string, unknown>) {
  if (body.action === 'status' || body.action === 'activate') return activation(pool, config, body);
  if (body.action === 'login') return login(pool, config, body);
  if (typeof body.session !== 'string' || !STUDENT_PROOF.test(body.session)) return INVALID;
  const digest = studentDigest(config.key, 'session', body.session);
  if (body.action === 'change') return changePassword(pool, config, digest, body);
  if (body.action === 'logout') {
    await pool.query('DELETE FROM katalis_private.session WHERE digest = $1', [digest]);
    return OK;
  }
  if (body.action !== 'session') return INVALID;
  const session = await pool.query(
    `SELECT 1 FROM katalis_private.session AS session JOIN katalis_private.student AS student ON student.id = session.student_id
     WHERE session.digest = $1 AND session.expires_at > now() AND student.enabled AND student.password_hash IS NOT NULL`, [digest]);
  return session.rowCount ? OK : INVALID;
}
