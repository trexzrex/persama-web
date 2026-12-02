import { readFile } from 'node:fs/promises';
import { Client } from 'pg';

const { KATALIS_ROSTER_NAMES: rosterFile, KATALIS_MIGRATION_DATABASE_URI: uri,
  KATALIS_MIGRATION_TARGET: target, KATALIS_MIGRATION_CA_FILE: caFile } = process.env;
const mode = process.argv[2];
let db;
let step = 'configuration';
try {
  if (!rosterFile || !uri || !['--check', '--apply'].includes(mode)) throw new Error();
  const url = new URL(uri);
  const fixture = uri === 'postgresql://katalis_registration_test@127.0.0.1:55438/katalis_registration_test';
  const production = url.protocol === 'postgresql:' && url.port === '5432' && url.pathname === '/postgres' &&
    /\.supabase\.(com|co)$/.test(url.hostname) && !url.search && !url.hash && Boolean(caFile);
  if (!(target === 'fixture' ? fixture : target === 'production' && production)) throw new Error();

  step = 'roster validation';
  const rows = (await readFile(rosterFile, 'utf8')).trim().split(/\r?\n/).map(line => JSON.parse(line));
  const roster = new Map();
  if (rows.length === 0 || rows.length > 5000) throw new Error();
  for (const row of rows) {
    if (!row || typeof row.digest !== 'string' || !/^[a-f0-9]{64}$/.test(row.digest) || roster.has(row.digest) ||
        typeof row.name !== 'string' || row.name.length > 120 || row.name !== row.name.trim() ||
        !/\p{L}/u.test(row.name) || /[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u.test(row.name)) throw new Error();
    roster.set(row.digest, row.name);
  }

  step = 'verified database connection';
  db = new Client({ connectionString: uri, ssl: fixture ? false : { ca: await readFile(caFile), rejectUnauthorized: true },
    connectionTimeoutMillis: 10_000 });
  await db.connect();
  await db.query(mode === '--check' ? 'BEGIN READ ONLY' : 'BEGIN');
  await db.query("SET LOCAL lock_timeout = '3s'; SET LOCAL statement_timeout = '15s'");
  if (mode === '--apply') await db.query('LOCK TABLE katalis_private.student IN SHARE ROW EXCLUSIVE MODE');

  step = 'active-account matching';
  const { rows: [counts] } = await db.query(`SELECT count(*)::int AS active,
    count(*) FILTER (WHERE nis_digest = ANY($1::text[]))::int AS matched
    FROM katalis_private.student WHERE enabled`, [[...roster.keys()]]);
  if (counts.active !== roster.size || counts.matched !== roster.size) {
    console.error(JSON.stringify({ roster: roster.size, ...counts }));
    throw new Error();
  }

  if (mode === '--apply') {
    step = 'official-name update';
    const { rowCount } = await db.query(`UPDATE katalis_private.student AS student SET official_name = roster.name
      FROM unnest($1::text[], $2::text[]) AS roster(digest, name)
      WHERE student.enabled AND student.nis_digest = roster.digest AND student.official_name IS DISTINCT FROM roster.name`,
    [[...roster.keys()], [...roster.values()]]);
    await db.query('COMMIT');
    console.log(JSON.stringify({ ...counts, updated: rowCount }));
  } else {
    await db.query('ROLLBACK');
    console.log(JSON.stringify(counts));
  }
} catch {
  await db?.query('ROLLBACK').catch(() => {});
  console.error(`Official name import stopped at ${step}.`);
  process.exitCode = 1;
} finally {
  await db?.end().catch(() => {});
}
