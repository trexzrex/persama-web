import { isIP } from 'node:net';
import { randomBytes } from 'node:crypto';
import type { DatabaseAdapter } from 'payload';
import { Pool as PgPool } from 'pg';

import { type StudentConfig, STUDENT_NIS, STUDENT_PROOF, studentDigest } from './katalis-student-access';
import { decryptPhone, encryptPhone, isPhone } from './katalis-directory';
import { hashPassword, isNewPassword, PASSWORD_MAX, usesPassword, verifyPassword } from './katalis-password';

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
const WRONG_PASSWORD = { status: 'wrong-password' } as const;
const INVALID_FIELDS = { status: 'invalid-fields' } as const;
const unsafeName = /[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u;

// The account name is shown back to the signed-in student on the KATALIS
// aspiration page. It is never used for authentication or authorization.
function accountName(value: unknown) {
  return typeof value === 'string' && value.length <= 120 && value === value.trim() &&
    /\p{L}/u.test(value) && !unsafeName.test(value) ? value : null;
}

// Sessions issued under the previous password policy are no longer valid.
export const SESSION_PURPOSE = 'nis-session';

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
  await pool.query(`DELETE FROM katalis_private.session WHERE expires_at <= now();
    DELETE FROM katalis_private.throttle WHERE time_window < floor(extract(epoch FROM now()) / 600) - 1;`);
}

async function login(pool: Pool, config: StudentConfig, body: Record<string, unknown>) {
  const { nis, password, ip } = body;
  if (typeof nis !== 'string' || !STUDENT_NIS.test(nis)) return INVALID;
  if (typeof password !== 'string' || password.length < 1 || password.length > PASSWORD_MAX) return INVALID;
  const nisDigest = studentDigest(config.key, 'nis', nis);
  const address = typeof ip === 'string' && ip.length <= 64 && isIP(ip) ? ip : 'unknown';
  if (!await underLimit(pool, studentDigest(config.key, 'ip', address), 240) ||
      !await underLimit(pool, studentDigest(config.key, 'login', nis), 10)) return { status: 'limited' };
  await expireOldRows(pool);
  // Accounts that never changed their password accept the NIS. Once a password
  // hash exists, only that password is accepted.
  const { rows } = await pool.query<{ id: string; passwordHash: string | null }>(
    `SELECT id, password_hash AS "passwordHash" FROM katalis_private.student
     WHERE nis_digest = $1 AND enabled`, [nisDigest]);
  const account = rows[0];
  if (!account || !verifyPassword(account.passwordHash, nis, password)) return INVALID;
  const session = randomBytes(32).toString('hex');
  await pool.query(
    'INSERT INTO katalis_private.session (digest, student_id) VALUES ($1, $2)',
    [studentDigest(config.key, SESSION_PURPOSE, session), account.id]);
  return { status: 'ok', session };
}

// Only a signed-in student can replace their own password. The current
// credential is either the stored hash or, before the first change, the NIS.
async function changePassword(pool: Pool, config: StudentConfig, body: Record<string, unknown>) {
  const { session, current, next } = body;
  if (typeof session !== 'string' || !STUDENT_PROOF.test(session)) return INVALID;
  if (typeof current !== 'string' || current.length < 1 || current.length > PASSWORD_MAX) return INVALID_FIELDS;
  if (!isNewPassword(next) || current === next) return INVALID_FIELDS;
  const digest = studentDigest(config.key, SESSION_PURPOSE, session);
  if (!await underLimit(pool, studentDigest(config.key, 'password', digest), 10)) return { status: 'limited' };
  const { rows } = await pool.query<{ id: string; nisDigest: string; passwordHash: string | null }>(
    `SELECT student.id, student.nis_digest AS "nisDigest", student.password_hash AS "passwordHash"
     FROM katalis_private.session AS session
     JOIN katalis_private.student AS student ON student.id = session.student_id
     WHERE session.digest = $1 AND session.expires_at > now() AND student.enabled`, [digest]);
  const account = rows[0];
  if (!account) return INVALID;
  const matches = usesPassword(account.passwordHash)
    ? verifyPassword(account.passwordHash, '', current)
    : studentDigest(config.key, 'nis', current) === account.nisDigest;
  if (!matches) return WRONG_PASSWORD;
  // A new password equal to the NIS would undo the point of the change.
  if (studentDigest(config.key, 'nis', next) === account.nisDigest) return INVALID_FIELDS;
  await pool.query('UPDATE katalis_private.student SET password_hash = $2 WHERE id = $1',
    [account.id, hashPassword(next)]);
  // Keep the session that made the change; other devices must sign in again.
  await pool.query('DELETE FROM katalis_private.session WHERE student_id = $1 AND digest <> $2',
    [account.id, digest]);
  return OK;
}

// The optional number is also available to admins through the contact export.
// It is encrypted at rest with the account's NIS digest as additional data.
async function savePhone(pool: Pool, config: StudentConfig, digest: string, value: string | null) {
  if (!await underLimit(pool, studentDigest(config.key, 'phone', digest), 10)) return { status: 'limited' };
  const { rows } = await pool.query<{ id: string; nisDigest: string }>(
    `SELECT student.id, student.nis_digest AS "nisDigest"
     FROM katalis_private.session AS session
     JOIN katalis_private.student AS student ON student.id = session.student_id
     WHERE session.digest = $1 AND session.expires_at > now() AND student.enabled`, [digest]);
  const account = rows[0];
  if (!account) return INVALID;
  const update = await pool.query('UPDATE katalis_private.student SET phone_encrypted = $2 WHERE id = $1',
    [account.id, value === null ? null : encryptPhone(config.key, account.nisDigest, value)]);
  return update.rowCount === 1 ? OK : INVALID;
}

const ASPIRATION_MAX = 2000;

// Students can send one message to the school; a named message stores the
// roster name, an anonymous one stores none at all.
export async function aspirationOperation(pool: Pool, config: StudentConfig, body: Record<string, unknown>) {
  if (typeof body.session !== 'string' || !STUDENT_PROOF.test(body.session)) return INVALID;
  const identity = body.identity;
  if (identity !== 'anonymous' && identity !== 'named') return INVALID_FIELDS;
  if (typeof body.message !== 'string') return INVALID_FIELDS;
  const message = body.message.trim();
  if (!message || message.length > ASPIRATION_MAX) return INVALID_FIELDS;
  const digest = studentDigest(config.key, SESSION_PURPOSE, body.session);
  if (!await underLimit(pool, studentDigest(config.key, 'aspirasi', digest), 10)) return { status: 'limited' };
  const { rows } = await pool.query<{ id: string; officialName: string | null }>(
    `SELECT student.id, student.official_name AS "officialName"
     FROM katalis_private.session AS session
     JOIN katalis_private.student AS student ON student.id = session.student_id
     WHERE session.digest = $1 AND session.expires_at > now() AND student.enabled`, [digest]);
  const account = rows[0];
  if (!account) return INVALID;
  const name = identity === 'named' ? accountName(account.officialName) : null;
  if (identity === 'named' && !name) return { status: 'name-missing' };
  await pool.query(
    `INSERT INTO katalis_private.aspiration (student_id, identity, official_name, message)
     VALUES ($1, $2, $3, $4)`, [account.id, identity, name, message]);
  return { status: 'received' };
}

export async function studentOperation(pool: Pool, config: StudentConfig, body: Record<string, unknown>) {
  if (body.action === 'login') return login(pool, config, body);
  if (typeof body.session !== 'string' || !STUDENT_PROOF.test(body.session)) return INVALID;
  const digest = studentDigest(config.key, SESSION_PURPOSE, body.session);
  if (body.action === 'password') return changePassword(pool, config, body);
  if (body.action === 'phone') return isPhone(body.value) ? savePhone(pool, config, digest, body.value) : INVALID_FIELDS;
  if (body.action === 'remove-phone') return body.confirmed === true ? savePhone(pool, config, digest, null) : INVALID_FIELDS;
  if (body.action === 'logout') {
    await pool.query('DELETE FROM katalis_private.session WHERE digest = $1', [digest]);
    return OK;
  }
  if (body.action !== 'session') return INVALID;
  const session = await pool.query(
    `SELECT 1 FROM katalis_private.session AS session JOIN katalis_private.student AS student ON student.id = session.student_id
     WHERE session.digest = $1 AND session.expires_at > now() AND student.enabled`, [digest]);
  if (!session.rowCount) return INVALID;
  // The name is display-only. A failed lookup keeps the session valid and
  // simply omits the name instead of turning a good login into an error.
  try {
    const { rows } = await pool.query<{ schoolClass: string | null; officialName: string | null; nisDigest: string; phoneEncrypted: string | null }>(
      `SELECT school_class AS "schoolClass", official_name AS "officialName", nis_digest AS "nisDigest", phone_encrypted AS "phoneEncrypted"
       FROM katalis_private.student
       WHERE id = (SELECT student_id FROM katalis_private.session WHERE digest = $1)`, [digest]);
    const row = rows[0];
    const name = accountName(row?.officialName);
    const phone = row ? decryptPhone(config.key, row.nisDigest, row.phoneEncrypted) : null;
    return { status: 'ok', ...(name && { officialName: name }), ...(phone && { phone }), ...(row?.schoolClass && { schoolClass: row.schoolClass }) };
  } catch {
    return OK;
  }
}
