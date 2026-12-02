import { readFile } from 'node:fs/promises';
import { Client } from 'pg';

import { APPLICATION_DEADLINE, APPLICATION_ORGANIZER_DEADLINE, APPLICATION_STAGES } from '../src/lib/katalis-application-fixture';
import { applicationEnabled, APPLICATION_DATABASE, APPLICATION_SLUG } from '../src/lib/katalis-local';
import { studentConfig, studentDigest } from '../src/lib/katalis-student-access';

const settings = studentConfig();
if (!applicationEnabled() || !settings || settings.databaseUri !== APPLICATION_DATABASE) {
  throw new Error('Refusing to seed outside the KATALIS application fixture mode.');
}
if ((process.env.PAYLOAD_SECRET?.length ?? 0) < 32) throw new Error('Set a local-only PAYLOAD_SECRET with at least 32 characters.');

const accounts = [
  { email: 'reviewer@fixture.example.test', nama: 'Peninjau Uji', password: process.env.KATALIS_FIXTURE_REVIEWER_PASSWORD || 'Fixture-Reviewer-3117!' },
  { email: 'unassigned@fixture.example.test', nama: 'Admin Uji Tanpa Penugasan', password: process.env.KATALIS_FIXTURE_UNASSIGNED_PASSWORD || 'Fixture-Unassigned-3117!' },
];
if (accounts[0].password === accounts[1].password || accounts.some(({ password }) => password.length < 12)) {
  throw new Error('Use different passwords of at least 12 characters for the two fixture admins.');
}

// Bootstrap only the named test DB on an already running local cluster.
const maintenance = new Client({ connectionString: APPLICATION_DATABASE.replace('/katalis_application_test?', '/postgres?'), ssl: false, connectionTimeoutMillis: 5000 });
try {
  await maintenance.connect();
  const database = await maintenance.query('SELECT 1 FROM pg_database WHERE datname = $1', ['katalis_application_test']);
  if (!database.rowCount) await maintenance.query('CREATE DATABASE katalis_application_test');
} finally {
  await maintenance.end();
}

// Use Payload's Local API to get the same published data and version as the admin.
const { getPayload } = await import('payload');
const { default: config } = await import('../src/payload.config');
const payload = await getPayload({ config });
try {
  const existing = await payload.find({ collection: 'katalis-lomba', where: { slug: { equals: APPLICATION_SLUG } }, draft: true, limit: 1, overrideAccess: true });
  const data = {
    slug: APPLICATION_SLUG, title: 'Uji Pengajuan Sekolah', category: 'Simulasi',
    summary: 'Lomba fiktif untuk menguji pengajuan lewat sekolah.',
    description: 'Simulasi lokal KATALIS. Tidak ada pendaftaran atau kegiatan nyata.',
    organizer: 'Panitia Simulasi KATALIS', requirements: 'Hanya akun siswa fiktif.',
    sourceUrl: 'https://example.test/uji-pengajuan-sekolah', registrationMode: 'sekolah',
    registrationDeadline: APPLICATION_ORGANIZER_DEADLINE, attendanceStages: APPLICATION_STAGES, _status: 'published',
  } as const;
  if (existing.docs[0]) await payload.update({ collection: 'katalis-lomba', id: existing.docs[0].id, data, draft: false, overrideAccess: true });
  else await payload.create({ collection: 'katalis-lomba', data, draft: false, overrideAccess: true });

  const ids = [];
  for (const account of accounts) {
    const found = await payload.find({ collection: 'users', where: { email: { equals: account.email } }, limit: 1, overrideAccess: true });
    const user = found.docs[0]
      ? await payload.update({ collection: 'users', id: found.docs[0].id, data: account, overrideAccess: true })
      : await payload.create({ collection: 'users', data: { ...account, kelompok: 'inti' }, overrideAccess: true });
    ids.push(user.id);
  }

  const pool = payload.db.pool;
  await pool.query((await readFile(new URL('./katalis-student.sql', import.meta.url), 'utf8')).replace(/^\uFEFF/, ''));
  await pool.query(await readFile(new URL('./katalis-application.sql', import.meta.url), 'utf8'));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO katalis_private.application_fixture (contest_slug, internal_deadline, reviewer_id)
      VALUES ($1, $2, $3) ON CONFLICT (contest_slug) DO UPDATE
      SET internal_deadline = EXCLUDED.internal_deadline, reviewer_id = EXCLUDED.reviewer_id`, [APPLICATION_SLUG, APPLICATION_DEADLINE, ids[0]]);
    const nises = ['00017001', '00017002', '00017003', '00017004'];
    await client.query(`INSERT INTO katalis_private.student (nis_digest) SELECT unnest($1::text[])
      ON CONFLICT (nis_digest) DO UPDATE SET enabled = true`, [nises.map(nis => studentDigest(settings.key, 'nis', nis))]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  console.log('Fixture seeded: published contest, four synthetic students and two synthetic admins. Existing receipts preserved.');
} finally {
  await payload.destroy();
}
