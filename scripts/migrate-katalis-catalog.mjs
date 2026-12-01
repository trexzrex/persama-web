import { readFile } from 'node:fs/promises';
import { Client } from 'pg';

const { KATALIS_MIGRATION_DATABASE_URI: uri, KATALIS_MIGRATION_TARGET: target, KATALIS_MIGRATION_CA_FILE: caFile } = process.env;
if (!uri || !['fixture', 'production'].includes(target)) throw new Error('Specify the migration database and target.');
const loopback = uri === 'postgresql://katalis_fixture@127.0.0.1:55431/katalis_restore_fixture?sslmode=disable';
const url = new URL(uri);
const supabase = (url.hostname.endsWith('.supabase.com') || url.hostname.endsWith('.supabase.co')) && url.port === '5432';
if (target === 'fixture' ? !loopback : !supabase || !caFile) {
  throw new Error('Migration target does not match the expected database host.');
}
if (!loopback && [...url.searchParams.keys()].some(key => key.startsWith('ssl'))) {
  throw new Error('Use the session connection string without SSL overrides.');
}

const ssl = loopback ? false : { ca: await readFile(caFile), rejectUnauthorized: true };
const db = new Client({ connectionString: uri, ssl, connectionTimeoutMillis: 10_000 });
try {
  await db.connect();
  await db.query('BEGIN');
  await db.query("SET LOCAL lock_timeout = '3s'; SET LOCAL statement_timeout = '15s'; SET LOCAL search_path = public, pg_catalog");
  const sql = await readFile(new URL('./katalis-catalog.sql', import.meta.url), 'utf8');
  await db.query(sql);
  await db.query('COMMIT');
  console.log('KATALIS catalog schema applied.');
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  console.error('KATALIS migration failed:', error.code || error.name);
  process.exitCode = 1;
} finally {
  await db.end();
}
