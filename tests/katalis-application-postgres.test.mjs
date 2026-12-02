import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { randomInt } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';

registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('./katalis-') && !specifier.endsWith('.ts')) return next(`${specifier}.ts`, context);
  if (specifier.startsWith('@/lib/katalis-')) return next(new URL(`../src/lib/${specifier.slice(6)}.ts`, import.meta.url).href, context);
  return next(specifier, context);
} });

test('fixture seed refuses other environments before connecting', () => {
  const seed = spawnSync(process.execPath, ['--conditions=development', 'scripts/seed-katalis-application.mjs'], {
    env: { ...process.env, NODE_ENV: 'production', KATALIS_LOCAL_APPLICATION: '1', DATABASE_URI: 'invalid' },
    encoding: 'utf8', timeout: 15_000,
  });
  assert.equal(seed.status, 1, seed.stderr);
  assert.match(seed.stderr, /Refusing to seed outside the KATALIS application fixture mode/);
});

test('application fixture uses session auth, preserves original receipt under retries, and gates reviewer reads', {
  skip: process.env.KATALIS_RUN_APPLICATION_PG_TEST !== '1',
}, async t => {
  const { applicationEnabled, APPLICATION_SLUG } = await import('../src/lib/katalis-local.ts');
  const { studentConfig, studentDigest } = await import('../src/lib/katalis-student-access.ts');
  const { studentOperation, studentPool, SESSION_PURPOSE } = await import('../src/lib/katalis-student-store.ts');
  const { readApplicationReview } = await import('../src/lib/katalis-application-review.ts');
  assert.ok(applicationEnabled(), 'use the dedicated seeded application fixture environment');
  const config = studentConfig();
  assert.ok(config);
  const pool = studentPool(config);
  const admin = new Pool({ connectionString: config.databaseUri, ssl: false });
  const digests = [];
  t.after(async () => {
    await admin.query('DELETE FROM katalis_private.student WHERE nis_digest = ANY($1)', [digests]);
    await Promise.all([admin.end(), pool.end()]);
  });

  const { POST } = await import('../src/app/api/katalis/v1/pengajuan/route.ts');
  const send = (session, action = 'status', group, other = {}) => POST(new Request(`${config.origin}/api/katalis/v1/pengajuan`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
    body: JSON.stringify({ slug: APPLICATION_SLUG, action, session, group, ...other }),
  }));
  const reply = async (...args) => {
    const response = await send(...args);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return response.json();
  };
  async function newStudent() {
    const nis = `00${Date.now()}${randomInt(1000, 9999)}`;
    const digest = studentDigest(config.key, 'nis', nis);
    const { rows: [{ id }] } = await admin.query('INSERT INTO katalis_private.student (nis_digest) VALUES ($1) RETURNING id', [digest]);
    digests.push(digest);
    const login = await studentOperation(pool, config, { action: 'login', nis, password: nis });
    assert.equal(login.status, 'ok');
    return { id, session: login.session };
  }

  const first = await newStudent();
  assert.deepEqual(await reply(first.session), { status: 'open', deadline: '2099-01-05' });
  assert.deepEqual(await reply(first.session, 'submit', 'X-NOT-A-GROUP'), { status: 'group' });
  const saved = {
    status: 'saved', group: 'uji-b', outcome: 'conflict', stages: [
      { name: 'Penyisihan Uji', date: '2099-01-15', outcome: 'conflict', reason: 'lab' },
      { name: 'Final Uji', date: '2099-01-16', outcome: 'unknown', reason: 'uncovered' },
    ],
  };
  assert.deepEqual(await reply(first.session, 'submit', 'uji-b', {
    outcome: 'clear', stages: [{ name: 'Override', date: '2099-01-10' }],
  }), saved);
  assert.deepEqual(await reply(first.session), saved);
  assert.deepEqual(await reply(first.session, 'submit', 'uji-a'), saved);
  assert.deepEqual(await reply(first.session, 'submit', 'bad'), saved);

  const second = await newStudent();
  assert.deepEqual(await reply(second.session, 'status', undefined, { studentId: first.id }), { status: 'open', deadline: '2099-01-05' });
  const [one, two] = await Promise.all([reply(second.session, 'submit', 'uji-a'), reply(second.session, 'submit', 'uji-c')]);
  assert.deepEqual(one, two);
  assert.deepEqual(await reply(second.session), one);
  assert.equal((await admin.query('SELECT 1 FROM katalis_private.application_receipt WHERE student_id = $1', [second.id])).rowCount, 1);

  await admin.query('UPDATE katalis_private.session SET expires_at = now() WHERE digest = $1',
    [studentDigest(config.key, SESSION_PURPOSE, second.session)]);
  assert.deepEqual(await reply(second.session), { status: 'invalid' });
  await admin.query('UPDATE katalis_private.student SET enabled = false WHERE id = $1', [first.id]);
  assert.deepEqual(await reply(first.session, 'submit', 'uji-a'), { status: 'invalid' });

  const { rows: users } = await admin.query('SELECT id, email FROM public.users WHERE email = ANY($1)',
    [['reviewer@fixture.example.test', 'unassigned@fixture.example.test']]);
  const idFor = prefix => users.find(user => user.email.startsWith(prefix)).id;
  assert.equal(await readApplicationReview({ id: idFor('unassigned@'), collection: 'users' }), null);
  assert.equal(await readApplicationReview({ id: idFor('reviewer@'), collection: 'other' }), null);
  const receipt = (await readApplicationReview({ id: idFor('reviewer@'), collection: 'users' })).find(row => row.student_id === first.id);
  assert.equal(receipt.outcome, 'conflict');
  assert.equal(receipt.schedule_revision, 'fixture-v1');
  assert.deepEqual(receipt.stages, saved.stages);

  const { rows: [{ internal_deadline: previous }] } = await admin.query('SELECT internal_deadline::text FROM katalis_private.application_fixture');
  const third = await newStudent();
  try {
    await admin.query("UPDATE katalis_private.application_fixture SET internal_deadline = '2099-01-04'");
    assert.deepEqual(await reply(third.session), { status: 'open', deadline: '2099-01-04' });
    await admin.query("UPDATE katalis_private.application_fixture SET internal_deadline = '2000-01-01'");
    assert.deepEqual(await reply(third.session, 'submit', 'uji-c'), { status: 'closed' });
  } finally {
    await admin.query('UPDATE katalis_private.application_fixture SET internal_deadline = $1', [previous]);
  }
});
