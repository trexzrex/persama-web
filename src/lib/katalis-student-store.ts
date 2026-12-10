import { isIP } from 'node:net';
import { randomBytes } from 'node:crypto';
import type { DatabaseAdapter } from 'payload';
import { Pool as PgPool } from 'pg';

import { type StudentConfig, STUDENT_NIS, STUDENT_PROOF, studentDigest } from './katalis-student-access';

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
  if (typeof nis !== 'string' || !STUDENT_NIS.test(nis) || password !== nis) return INVALID;
  const nisDigest = studentDigest(config.key, 'nis', nis);
  const address = typeof ip === 'string' && ip.length <= 64 && isIP(ip) ? ip : 'unknown';
  if (!await underLimit(pool, studentDigest(config.key, 'ip', address), 240) ||
      !await underLimit(pool, studentDigest(config.key, 'login', nis), 10)) return { status: 'limited' };
  await expireOldRows(pool);
  const session = randomBytes(32).toString('hex');
  const result = await pool.query(
    `WITH account AS (
      SELECT id FROM katalis_private.student WHERE nis_digest = $2 AND enabled FOR UPDATE
    ) INSERT INTO katalis_private.session (digest, student_id) SELECT $1, id FROM account`,
    [studentDigest(config.key, SESSION_PURPOSE, session), nisDigest]);
  return result.rowCount ? { status: 'ok', session } : INVALID;
}

export async function studentOperation(pool: Pool, config: StudentConfig, body: Record<string, unknown>) {
  if (body.action === 'login') return login(pool, config, body);
  if (typeof body.session !== 'string' || !STUDENT_PROOF.test(body.session)) return INVALID;
  const digest = studentDigest(config.key, SESSION_PURPOSE, body.session);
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
    const { rows } = await pool.query<{ officialName: string | null }>(
      `SELECT official_name AS "officialName" FROM katalis_private.student
       WHERE id = (SELECT student_id FROM katalis_private.session WHERE digest = $1)`, [digest]);
    const name = accountName(rows[0]?.officialName);
    return name ? { status: 'ok', officialName: name } : OK;
  } catch {
    return OK;
  }
}
