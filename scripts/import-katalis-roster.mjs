import { readFile } from 'node:fs/promises';
import { Client } from 'pg';

const { KATALIS_ROSTER_DIGESTS: rosterFile, KATALIS_MIGRATION_DATABASE_URI: uri,
  KATALIS_MIGRATION_TARGET: target, KATALIS_MIGRATION_CA_FILE: caFile } = process.env;
if (!rosterFile || !uri || !['fixture', 'production'].includes(target)) {
  throw new Error('Specify the roster digests, database, and target.');
}
const loopback = uri === 'postgresql://katalis_fixture@127.0.0.1:55431/katalis_student_test?sslmode=disable';
const url = new URL(uri);
const supabase = (url.hostname.endsWith('.supabase.com') || url.hostname.endsWith('.supabase.co')) && url.port === '5432';
if (target === 'fixture' ? !loopback : !supabase || !caFile) {
  throw new Error('Roster target does not match the expected database host.');
}
if (!loopback && [...url.searchParams.keys()].some(key => key.startsWith('ssl'))) {
  throw new Error('Use the session connection string without SSL overrides.');
}

// The digest file holds one lowercase HMAC per student and nothing else.
const digests = (await readFile(rosterFile, 'ascii')).split('\n').filter(Boolean);
if (!digests.length || digests.length > 5000 || digests.some(line => !/^[0-9a-f]{64}$/.test(line))) {
  throw new Error('Roster digests are not a plain list of 64-character HMACs.');
}
if (new Set(digests).size !== digests.length) throw new Error('Roster digests contain duplicates.');

const ssl = loopback ? false : { ca: await readFile(caFile), rejectUnauthorized: true };
const db = new Client({ connectionString: uri, ssl, connectionTimeoutMillis: 10_000 });
try {
  await db.connect();
  await db.query('BEGIN');
  await db.query("SET LOCAL lock_timeout = '3s'; SET LOCAL statement_timeout = '30s'; SET LOCAL search_path = public, pg_catalog");
  await db.query(await readFile(new URL('./katalis-student.sql', import.meta.url), 'utf8'));
  const before = await db.query('SELECT count(*)::int AS total FROM katalis_private.student');
  await db.query(
    'INSERT INTO katalis_private.student (nis_digest) SELECT unnest($1::text[]) ON CONFLICT (nis_digest) DO NOTHING',
    [digests],
  );
  const after = await db.query('SELECT count(*)::int AS total FROM katalis_private.student');
  await db.query('COMMIT');
  console.log(`Roster imported: ${after.rows[0].total - before.rows[0].total} new, ${before.rows[0].total} already present.`);
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  console.error('Roster import failed:', error.code || error.name);
  process.exitCode = 1;
} finally {
  await db.end();
}
