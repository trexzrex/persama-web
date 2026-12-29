import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { Pool } from 'pg';

registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('./katalis-') && !specifier.endsWith('.ts')) return next(`${specifier}.ts`, context);
  return next(specifier, context);
} });

test('production registration transactions and reviewer isolation on freshly seeded loopback PostgreSQL', {
  skip: process.env.KATALIS_RUN_REGISTRATION_PG_TEST !== '1',
}, async t => {
  const { registrationOperation } = await import('../src/lib/katalis-registration-store.ts');
  const { registrationResponse } = await import('../src/lib/katalis-registration-http.ts');
  const { registrationEnvelope } = await import('../src/lib/katalis-registration-policy.ts');
  const { registrationApprove, registrationReview, registrationReviewer } = await import('../src/lib/katalis-registration-review.ts');
  const { studentDigest } = await import('../src/lib/katalis-student-access.ts');
  const { SESSION_PURPOSE } = await import('../src/lib/katalis-student-store.ts');
  // Fixed loopback destination and dummy values. No dotenv, ambient database URI, or production connection.
  const pool = new Pool({ connectionString: 'postgresql://katalis_registration_test@127.0.0.1:55438/katalis_registration_test', ssl: false, connectionTimeoutMillis: 3000 });
  t.after(() => pool.end());
  const { rows: [database] } = await pool.query(`SELECT current_database() AS name, inet_server_addr()::text AS addr,
    (SELECT count(*)::int FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog', 'information_schema')) AS tables`);
  assert.deepEqual(database, { name: 'katalis_registration_test', addr: '127.0.0.1/32', tables: 0 });
  const sql = async file => (await readFile(new URL(`../scripts/${file}`, import.meta.url), 'utf8')).replace(/^\uFEFF/, '');
  await pool.query(`CREATE TABLE public.users (id serial PRIMARY KEY); INSERT INTO users (id) VALUES (1), (2);
    CREATE TABLE public.payload_locked_documents_rels (id serial PRIMARY KEY);
    DO $$ BEGIN CREATE ROLE katalis_local_data_api; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
  await pool.query(await sql('katalis-catalog.sql'));
  await pool.query(await sql('katalis-student.sql'));
  await pool.query(await sql('katalis-registration.sql'));
  await pool.query(await sql('katalis-registration-decision.sql'));
  await pool.query(await sql('katalis-student-name.sql'));

  const slug = 'lomba-uji-integrasi';
  const { rows: [{ id }] } = await pool.query(`INSERT INTO public.katalis_lomba
    (slug, title, category, summary, description, organizer, requirements, source_url, registration_mode, registration_deadline,
     _status, application_deadline, application_reviewer_id)
    VALUES ($1, 'Lomba Uji Integrasi', 'Sains', 'Ringkasan', 'Deskripsi', 'Panitia', 'Siswa', 'https://organizer.example.test/lomba',
      'sekolah', '2099-01-10', 'published', '2099-01-05T16:00', 1)
    RETURNING id`, [slug]);
  await pool.query(`INSERT INTO public.katalis_lomba_attendance_stages (_order, _parent_id, id, name, date)
    VALUES (1, $1, 'one', 'Penyisihan', '2099-02-01'), (2, $1, 'two', 'Final', NULL)`, [id]);

  const env = {
    NODE_ENV: 'production', VERCEL_ENV: 'production', KATALIS_STUDENT_LIVE: '1', KATALIS_REGISTRATION_INTAKE: '1', KATALIS_REGISTRATION_DECISIONS: '1',
    KATALIS_STUDENT_TOKEN: 'a'.repeat(64), KATALIS_STUDENT_KEY: 'b'.repeat(64),
    KATALIS_STUDENT_DATABASE_URI: 'postgresql://fixture@not-connected.supabase.co:5432/postgres',
    KATALIS_STUDENT_DB_CA: 'never used',
  };
  async function addStudent(digit, officialName) {
    const session = digit.repeat(64);
    const digest = studentDigest(env.KATALIS_STUDENT_KEY, SESSION_PURPOSE, session);
    await pool.query(`WITH student AS (INSERT INTO katalis_private.student (nis_digest, official_name) VALUES ($1, $3) RETURNING id)
      INSERT INTO katalis_private.session (digest, student_id) SELECT $2, id FROM student`, [session, digest, officialName]);
    return session;
  }
  const [first, second, third, unnamed] = await Promise.all([
    addStudent('1', 'Nama Resmi Contoh'), addStudent('2', 'Nama Kedua'), addStudent('3', 'Nama Ketiga'), addStudent('4', null),
  ]);
  const result = { status: 'unknown', dates: [
    { name: 'Penyisihan', date: '2099-02-01', status: 'clear', reason: 'Tidak bentrok' },
    { name: 'Final', date: null, status: 'unknown', reason: 'Tanggal belum diumumkan' },
  ] };
  const submission = { action: 'submit', group: 'X-G1', result, scheduleRevision: 'jadwal-uji-v1' };
  const call = async (session, payload = {}, settings = env) => {
    const request = new Request('https://persama.my.id/api/katalis/v1/pendaftaran', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.KATALIS_STUDENT_TOKEN}` },
      body: JSON.stringify({ slug, action: 'status', session, ...payload }),
    });
    const response = await registrationResponse(request, settings, (config, envelope, intake, decisions) => registrationOperation(pool, config.key, envelope, intake, decisions));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return response.json();
  };

  assert.deepEqual(await call(first), { status: 'open', deadline: '2099-01-05T16:00', officialName: 'Nama Resmi Contoh' });
  assert.deepEqual(await call(first, { action: 'list', slug: undefined }), { status: 'listed', entries: [] });
  assert.deepEqual(await registrationReview(pool, { collection: 'users', id: 1 }, 1, false), { rows: [], nextPage: false });
  assert.deepEqual(await call(unnamed), { status: 'name-missing' });
  assert.deepEqual(await call(unnamed, { ...submission, name: 'Nama yang Dikirim' }), { status: 'name-missing' });
  assert.deepEqual(await call(first, { action: 'list', slug: undefined }), { status: 'listed', entries: [] });
  assert.deepEqual(await call('9'.repeat(64)), { status: 'invalid' });
  assert.deepEqual(await call(first, { ...submission, group: 'XI-G1' }), { status: 'invalid-fields' });
  for (const dates of [
    [{ ...result.dates[0], name: 'Nama lama' }, result.dates[1]],
    [{ ...result.dates[0], date: '2099-02-02' }, result.dates[1]],
    [...result.dates].reverse(), [result.dates[0]],
  ]) assert.deepEqual(await call(first, { ...submission, result: { ...result, dates } }), { status: 'changed' });

  // A stage-only edit in progress must delay a submit; once the submit gets
  // the contest lock, it must see the new stage, not the pre-lock snapshot.
  const edit = await pool.connect();
  try {
    await edit.query('BEGIN');
    await edit.query(`UPDATE public.katalis_lomba_attendance_stages SET name = 'Nama baru' WHERE id = 'one'`);
    const submit = registrationOperation(pool, env.KATALIS_STUDENT_KEY, registrationEnvelope({ slug, session: third, ...submission }), true, true);
    let waiting = false;
    for (let check = 0; check < 100 && !waiting; check++) {
      waiting = Boolean((await pool.query(`SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock'
         AND state = 'active' AND query LIKE '%FOR SHARE OF contest%'`)).rowCount);
      if (!waiting) await new Promise(resolve => setTimeout(resolve, 10));
    }
    await edit.query('COMMIT');
    assert.equal(waiting, true);
    assert.deepEqual(await submit, { status: 'changed' });
  } finally {
    await edit.query('ROLLBACK');
    edit.release();
  }
  await pool.query(`UPDATE public.katalis_lomba_attendance_stages SET name = 'Penyisihan' WHERE id = 'one'`);

  const [one, two] = await Promise.all([
    call(first, { ...submission, name: 'Nama yang Dikirim' }), call(first, { ...submission, group: 'X-A2' }),
  ]);
  assert.deepEqual(one, two);
  assert.equal(one.status, 'received');
  assert.equal(one.decision, 'pending');
  assert.match(one.receipt.receivedAt, /^\d{4}-\d{2}-\d{2}T.*Z$/);
  assert.deepEqual(Object.keys(one.receipt).sort(), ['group', 'receivedAt', 'result', 'scheduleRevision']);
  assert.deepEqual(one.receipt.result, result);
  assert.equal(one.receipt.scheduleRevision, 'jadwal-uji-v1');
  assert.deepEqual(await call(second, { studentId: first }), { status: 'open', deadline: '2099-01-05T16:00', officialName: 'Nama Kedua' });
  assert.deepEqual(await call(first, { action: 'list', slug: undefined }), { status: 'listed', entries: [
    { slug, title: 'Lomba Uji Integrasi', decision: 'pending', receivedAt: one.receipt.receivedAt },
  ] });
  assert.deepEqual(await call(second, { action: 'list', slug: undefined, studentId: first }), { status: 'listed', entries: [] });

  assert.equal(await registrationReviewer(pool, { collection: 'users', id: 1 }), true);
  assert.equal(await registrationReviewer(pool, { collection: 'users', id: 2 }), false);
  assert.equal(await registrationReview(pool, { collection: 'users', id: 2 }, 1, true), null);
  assert.equal(await registrationReview(pool, { collection: 'another', id: 1 }, 1, true), null);
  const review = await registrationReview(pool, { collection: 'users', id: 1 }, 1, true);
  assert.equal(review.rows.length, 1);
  await pool.query('UPDATE katalis_private.student SET official_name = $2 WHERE nis_digest = $1', [first, 'Nama Dikoreksi']);
  assert.equal(review.rows[0].name, 'Nama Resmi Contoh');
  assert.equal((await registrationReview(pool, { collection: 'users', id: 1 }, 1, true)).rows[0].name, 'Nama Resmi Contoh');
  assert.equal(review.rows[0].stagesChanged, false);
  assert.equal(Object.hasOwn(review.rows[0], 'student_id'), false);
  assert.deepEqual(review.rows[0].result, result);
  assert.equal(review.rows[0].decision, 'pending');

  await pool.query(`UPDATE public.katalis_lomba SET application_deadline = '2000-01-01T12:00', slug = 'nama-baru' WHERE id = $1`, [id]);
  assert.deepEqual(await call(first, { slug: 'nama-baru' }), one);
  assert.deepEqual(await call(first, { ...submission, slug: 'nama-baru', group: 'invalid' }), one);
  assert.deepEqual(await call(second, { ...submission, slug: 'nama-baru' }), { status: 'closed' });
  const receiptId = review.rows[0].id;
  const reviewer = { collection: 'users', id: 1 };
  const noIntake = { ...env, KATALIS_REGISTRATION_INTAKE: undefined };
  assert.equal(await registrationApprove(pool, { collection: 'users', id: 2 }, receiptId, review.rows[0].reviewRevision), 'unavailable');
  assert.equal(await registrationApprove(pool, { collection: 'other', id: 1 }, receiptId, review.rows[0].reviewRevision), 'unavailable');
  const beforeStageEdit = (await registrationReview(pool, reviewer, 1, true)).rows[0];
  await pool.query(`UPDATE public.katalis_lomba_attendance_stages SET name = 'Penyisihan revisi' WHERE id = 'one'`);
  assert.equal(await registrationApprove(pool, reviewer, receiptId, beforeStageEdit.reviewRevision), 'changed');
  assert.deepEqual(await call(first, { slug: 'nama-baru', action: 'status' }, noIntake), one);
  const revised = (await registrationReview(pool, reviewer, 1, true)).rows[0];
  assert.match(revised.reviewRevision, /^[a-f0-9]{64}$/);
  assert.notEqual(revised.reviewRevision, beforeStageEdit.reviewRevision);
  assert.equal(await registrationApprove(pool, reviewer, receiptId, revised.reviewRevision), 'approved');
  assert.equal(await registrationApprove(pool, reviewer, receiptId, revised.reviewRevision), 'approved');
  assert.deepEqual((await registrationReview(pool, reviewer, 1, true)).rows, []);
  assert.equal((await registrationReview(pool, reviewer, 1, true, 'approved')).rows[0].decision, 'approved');
  assert.deepEqual(await call(first, { action: 'list', slug: undefined }), { status: 'listed', entries: [
    { slug: 'nama-baru', title: 'Lomba Uji Integrasi', decision: 'approved', receivedAt: one.receipt.receivedAt },
  ] });
  assert.deepEqual(await call(first, { slug: 'nama-baru' }), { ...one, decision: 'approved' });
  assert.deepEqual(await call(first, { action: 'list', slug: undefined }, noIntake), { status: 'listed', entries: [
    { slug: 'nama-baru', title: 'Lomba Uji Integrasi', decision: 'approved', receivedAt: one.receipt.receivedAt },
  ] });
  assert.deepEqual(await call(first, { slug: 'nama-baru' }, noIntake), { ...one, decision: 'approved' });
  assert.deepEqual(await call(second, { slug: 'nama-baru' }, noIntake), { status: 'closed' });
  assert.deepEqual(await call(second, { ...submission, slug: 'nama-baru' }, noIntake), { status: 'closed' });
  await pool.query(`UPDATE public.katalis_lomba SET _status = 'draft', title = 'Judul draf privat' WHERE id = $1`, [id]);
  assert.deepEqual(await call(first, { action: 'list', slug: undefined }, noIntake), { status: 'listed', entries: [
    { slug: 'nama-baru', title: 'Lomba tidak lagi terbit', decision: 'approved', receivedAt: one.receipt.receivedAt },
  ] });
  await pool.query(`UPDATE public.katalis_lomba_attendance_stages SET name = 'Nama baru' WHERE id = 'one'`);
  assert.equal((await registrationReview(pool, reviewer, 1, true, 'approved')).rows[0].stagesChanged, true);
  await pool.query(`UPDATE katalis_private.student SET enabled = false WHERE nis_digest = $1`, [first]);
  assert.deepEqual(await call(first, { slug: 'nama-baru' }), { status: 'invalid' });
  assert.deepEqual(await call(first, { action: 'list', slug: undefined }, noIntake), { status: 'invalid' });
  await pool.query(`UPDATE public.katalis_lomba SET application_reviewer_id = 2 WHERE id = $1`, [id]);
  assert.equal(await registrationReview(pool, reviewer, 1, true), null);
  assert.equal(await registrationApprove(pool, reviewer, receiptId, revised.reviewRevision), 'unavailable');
  assert.equal(await registrationReview(pool, reviewer, 1, true, 'approved'), null);
  assert.equal((await registrationReview(pool, { collection: 'users', id: 2 }, 1, true, 'approved')).rows.length, 1);
  // A tie spans both pages. The last UUID arrived earlier than all the others.
  await pool.query(`WITH students AS (
    INSERT INTO katalis_private.student (nis_digest, official_name)
    SELECT lpad(n::text, 64, '0'), 'Contoh' FROM generate_series(1, 22) n RETURNING id, nis_digest
  ) INSERT INTO katalis_private.registration_receipt
      (id, student_id, contest_id, full_name, class_group, result, contest_revision, received_at)
    SELECT right(s.nis_digest, 32)::uuid, s.id, r.contest_id, 'Contoh', r.class_group, r.result, r.contest_revision,
      CASE WHEN right(s.nis_digest, 2) = '22' THEN timestamp '2025-01-01' ELSE timestamp '2025-01-02' END
    FROM students s CROSS JOIN katalis_private.registration_receipt r WHERE r.id = $1`, [receiptId]);
  const assigned = { collection: 'users', id: 2 };
  const firstPage = await registrationReview(pool, assigned, 1, true);
  const secondPage = await registrationReview(pool, assigned, 2, true);
  assert.equal(firstPage.nextPage, true);
  assert.equal(secondPage.nextPage, false);
  assert.deepEqual([...firstPage.rows, ...secondPage.rows].map(row => Number(row.id.slice(-2))),
    [22, ...Array.from({ length: 21 }, (_, i) => i + 1)]);
  assert.equal(await registrationReview(pool, reviewer, 2, true), null);
  const { rows: [privacy] } = await pool.query(`SELECT has_schema_privilege('katalis_local_data_api', 'katalis_private', 'USAGE') AS usage,
    has_table_privilege('katalis_local_data_api', 'katalis_private.registration_receipt', 'SELECT') AS read,
    (SELECT relrowsecurity FROM pg_class WHERE oid = 'katalis_private.registration_receipt'::regclass) AS rls`);
  assert.deepEqual(privacy, { usage: false, read: false, rls: true });
});
