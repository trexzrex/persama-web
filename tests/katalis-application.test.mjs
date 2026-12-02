import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('./katalis-') && !specifier.endsWith('.ts')) return next(`${specifier}.ts`, context);
  if (specifier.startsWith('@/lib/katalis-')) return next(new URL(`../src/lib/${specifier.slice(6)}.ts`, import.meta.url).href, context);
  return next(specifier, context);
} });

const env = {
  NODE_ENV: 'development', KATALIS_LOCAL_STUDENT: '1', KATALIS_LOCAL_APPLICATION: '1',
  DATABASE_URI: 'postgresql://katalis_fixture@127.0.0.1:55431/katalis_application_test?sslmode=disable',
  KATALIS_STUDENT_TOKEN: 'a'.repeat(64), KATALIS_STUDENT_KEY: 'b'.repeat(64),
};

test('application mode uses existing student auth only with both flags and the exact loopback database', async () => {
  const { studentConfig } = await import('../src/lib/katalis-student-access.ts');
  const { applicationEnabled } = await import('../src/lib/katalis-local.ts');
  assert.equal(applicationEnabled(env), true);
  assert.equal(studentConfig(env)?.databaseUri, env.DATABASE_URI);
  for (const override of [
    { KATALIS_LOCAL_STUDENT: '' }, { KATALIS_LOCAL_APPLICATION: '' }, { NODE_ENV: 'production' },
    { VERCEL_ENV: 'preview' }, { VERCEL: '1' }, { KATALIS_LOCAL_CATALOG: '1' }, { KATALIS_STUDENT_LIVE: '1' },
    { DATABASE_URI: env.DATABASE_URI.replace('55431', '55432') },
    { DATABASE_URI: env.DATABASE_URI.replace('127.0.0.1', 'localhost') },
    { DATABASE_URI: env.DATABASE_URI.replace('katalis_application_test', 'katalis_student_test') },
  ]) {
    assert.equal(applicationEnabled({ ...env, ...override }), false);
    assert.equal(studentConfig({ ...env, ...override }), null);
  }
});

test('schedule keeps per-stage reasons, treats missing coverage as unknown, and never uses a deadline', async () => {
  const { evaluateFixtureSchedule } = await import('../src/lib/katalis-application-fixture.ts');
  const stages = [{ name: 'Penyisihan Uji', date: '2099-01-15' }, { name: 'Final Uji', date: '2099-01-16' }];
  assert.deepEqual(evaluateFixtureSchedule('uji-b', stages), {
    outcome: 'conflict', stages: [
      { ...stages[0], outcome: 'conflict', reason: 'lab' },
      { ...stages[1], outcome: 'unknown', reason: 'uncovered' },
    ],
  });
  assert.equal(evaluateFixtureSchedule('uji-a', stages).outcome, 'clear');
  assert.equal(evaluateFixtureSchedule('uji-c', stages).outcome, 'unknown');
  assert.deepEqual(evaluateFixtureSchedule('uji-a', [stages[0], { name: 'Final', date: null }]), {
    outcome: 'unknown', stages: [
      { ...stages[0], outcome: 'clear', reason: 'no-conflict' },
      { name: 'Final', date: null, outcome: 'unknown', reason: 'missing-date' },
    ],
  });
  assert.equal(evaluateFixtureSchedule('uji-a', [stages[0]]).outcome, 'unknown');
  assert.equal(evaluateFixtureSchedule('uji-a', [stages[0], { ...stages[1], date: stages[0].date }]).outcome, 'unknown');
});

test('application route hides wrong origin, token and slug; unauthenticated status is invalid', async t => {
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const { POST } = await import('../src/app/api/katalis/v1/pengajuan/route.ts');
  const request = (port, token, slug) => new Request(`http://127.0.0.1:${port}/api/katalis/v1/pengajuan`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'status', slug, session: '' }),
  });
  const slug = 'uji-pengajuan-sekolah';
  for (const args of [[3118, env.KATALIS_STUDENT_TOKEN, slug], [3117, 'no-token', slug], [3117, env.KATALIS_STUDENT_TOKEN, 'other-slug']]) {
    const response = await POST(request(...args));
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
  const invalid = await POST(request(3117, env.KATALIS_STUDENT_TOKEN, slug));
  assert.equal(invalid.status, 200);
  assert.deepEqual(await invalid.json(), { status: 'invalid' });
  process.env.KATALIS_LOCAL_APPLICATION = '0';
  assert.equal((await POST(request(3117, env.KATALIS_STUDENT_TOKEN, slug))).status, 404);
});

test('NextRequest normalizes loopback URL but retains the backend Host', async () => {
  const { NextRequest } = await import('next/server.js');
  const { applicationRequestAllowed } = await import('../src/lib/katalis-local.ts');
  const localUrl = 'http://127.0.0.1:3117/api/katalis/v1/lomba';
  assert.equal(applicationRequestAllowed(new NextRequest(localUrl, { headers: { host: '127.0.0.1:3117' } })), true);
  assert.equal(applicationRequestAllowed(new NextRequest(localUrl, { headers: { host: '127.0.0.1:3118' } })), false);
  assert.equal(applicationRequestAllowed(new NextRequest(localUrl, { headers: { host: 'fixture.example.test:3117' } })), false);
  const bound = 'http://0.0.0.0:3117/api/katalis/v1/lomba';
  assert.equal(applicationRequestAllowed(new NextRequest(bound, { headers: { host: '127.0.0.1:3117' } })), true);
  assert.equal(applicationRequestAllowed(new NextRequest(bound, { headers: { host: '192.168.100.8:3117' } })), false);
});

test('fixture storage view skips R2 even if storage settings are inherited', async t => {
  let requests = 0;
  const server = createServer((_req, res) => {
    requests++;
    res.writeHead(200, { 'Content-Type': 'application/xml' });
    res.end('<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Size>5</Size></Contents></ListBucketResult>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); });
  for (const [key, value] of Object.entries({
    ...env, R2_BUCKET: 'fixture', R2_ENDPOINT: `http://127.0.0.1:${server.address().port}`,
    R2_ACCESS_KEY_ID: 'fixture-only', R2_SECRET_ACCESS_KEY: 'fixture-only',
  })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }

  const { bacaStorageR2 } = await import('../src/lib/storage-r2.ts');
  assert.equal(await bacaStorageR2(), null);
  assert.equal(requests, 0);
  process.env.KATALIS_LOCAL_APPLICATION = '0';
  process.env.DATABASE_URI = '';
  assert.equal((await bacaStorageR2())?.byte, 5);
  assert.equal(requests, 1);
});
