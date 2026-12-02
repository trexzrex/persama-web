import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  return next(specifier === './katalis-local' ? `${specifier}.ts` : specifier, context);
} });
const { authorizedStudentService, studentConfig } = await import('../src/lib/katalis-student-access.ts');

const token = randomBytes(32).toString('hex');
const key = randomBytes(32).toString('hex');
const fixture = {
  NODE_ENV: 'development', KATALIS_LOCAL_STUDENT: '1',
  DATABASE_URI: 'postgresql://katalis_fixture@127.0.0.1:55431/katalis_student_test?sslmode=disable',
  KATALIS_STUDENT_TOKEN: token, KATALIS_STUDENT_KEY: key,
};

test('student access stays off in preview, with a different database, or with a reused key', () => {
  assert.equal(studentConfig({}), null);
  assert.equal(studentConfig({ ...fixture, NODE_ENV: 'production', VERCEL_ENV: 'preview' }), null);
  assert.equal(studentConfig({ ...fixture, DATABASE_URI: 'postgresql://elsewhere.example/catalog' }), null);
  assert.equal(studentConfig({ ...fixture, KATALIS_STUDENT_KEY: token }), null);
  assert.equal(studentConfig({ ...fixture, KATALIS_CATALOG_TOKEN: token }), null);
});

test('only the dedicated server credential can reach student operations', () => {
  const config = studentConfig(fixture);
  assert.equal(authorizedStudentService(`Bearer ${token}`, config), true);
  assert.equal(authorizedStudentService('Bearer ' + 'a'.repeat(64), config), false);
});

test('production student access requires the live flag and a dedicated Supabase session URI', () => {
  const studentDb = 'postgresql://user@pooler.supabase.com:5432/postgres';
  const env = { ...fixture, NODE_ENV: 'production', VERCEL_ENV: 'production', KATALIS_LOCAL_STUDENT: '',
    DATABASE_URI: 'postgresql://user@pooler.supabase.com:6543/postgres?pgbouncer=true',
    KATALIS_STUDENT_DATABASE_URI: studentDb, KATALIS_STUDENT_DB_CA: 'fixture-ca' };
  assert.equal(studentConfig(env), null);
  const live = { ...env, KATALIS_STUDENT_LIVE: '1' };
  assert.equal(studentConfig(live)?.origin, 'https://persama.my.id');
  assert.equal(studentConfig(live)?.databaseUri, studentDb);
  assert.equal(studentConfig({ ...live, KATALIS_STUDENT_DATABASE_URI: `${studentDb}?sslmode=prefer` }), null);
  assert.equal(studentConfig({ ...live, KATALIS_STUDENT_DATABASE_URI: 'postgresql://user@elsewhere.example:5432/postgres' }), null);
  assert.equal(studentConfig({ ...live, KATALIS_STUDENT_DATABASE_URI: undefined }), null);
  assert.equal(studentConfig({ ...live, KATALIS_STUDENT_DB_CA: '' }), null);
});
