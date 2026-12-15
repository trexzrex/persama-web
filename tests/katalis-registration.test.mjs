import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('./katalis-') && !specifier.endsWith('.ts')) return next(`${specifier}.ts`, context);
  if (specifier.startsWith('@/lib/katalis-')) return next(new URL(`../src/lib/${specifier.slice(6)}.ts`, import.meta.url).href, context);
  if (specifier.startsWith('../lib/katalis-')) return next(`${specifier}.ts`, context);
  return next(specifier, context);
} });

const env = {
  NODE_ENV: 'production', VERCEL_ENV: 'production', KATALIS_STUDENT_LIVE: '1',
  KATALIS_STUDENT_TOKEN: 'a'.repeat(64), KATALIS_STUDENT_KEY: 'b'.repeat(64),
  KATALIS_STUDENT_DATABASE_URI: 'postgresql://fixture@db.example.supabase.co:5432/postgres',
  KATALIS_STUDENT_DB_CA: 'not a real certificate',
};
const url = 'https://persama.my.id/api/katalis/v1/pendaftaran';
const session = 'd'.repeat(64);

test('registration wraps the production-only student config and rejects preview and fixtures', async () => {
  const { registrationConfig, registrationRequestAllowed } = await import('../src/lib/katalis-registration-access.ts');
  assert.equal(registrationConfig(env)?.origin, 'https://persama.my.id');
  assert.equal(registrationConfig({ ...env, VERCEL_ENV: 'preview' }), null);
  assert.equal(registrationConfig({ ...env, KATALIS_LOCAL_CATALOG: '1' }), null);
  assert.equal(registrationConfig({ ...env, KATALIS_LOCAL_APPLICATION: '1' }), null);
  assert.equal(registrationConfig({ ...env, KATALIS_STUDENT_DATABASE_URI: 'postgresql://127.0.0.1:55438/postgres' }), null);
  assert.equal(registrationRequestAllowed(new Request(url, { headers: { host: 'persama.my.id' } })), true);
  assert.equal(registrationRequestAllowed(new Request(url.replace('persama.my.id', '127.0.0.1:3158'), {
    headers: { host: 'persama.my.id', 'x-forwarded-proto': 'https' },
  })), true);
  assert.equal(registrationRequestAllowed(new Request(url.replace('persama.my.id', '127.0.0.1:3158'), {
    headers: { host: 'persama.my.id' },
  })), false);
  assert.equal(registrationRequestAllowed(new Request(url.replace('persama.my.id', 'preview.example.test'), {
    headers: { host: 'persama.my.id', 'x-forwarded-proto': 'https' },
  })), false);
  assert.equal(registrationRequestAllowed(new Request(url, { headers: { host: 'preview.example.test' } })), false);
  assert.equal(registrationRequestAllowed(new Request(url, { headers: { host: 'persama.my.id', 'x-forwarded-proto': 'http' } })), false);
  assert.equal(registrationRequestAllowed(new Request(url.replace('https:', 'http:'))), false);
  assert.equal(registrationRequestAllowed(new Request(url.replace('persama.my.id', 'localhost:3117'))), false);
});

test('service denies wrong host or credential and rejects a malformed body', async () => {
  const { registrationResponse } = await import('../src/lib/katalis-registration-http.ts');
  const call = (href, token, mode) => registrationResponse(new Request(href, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: 'not JSON',
  }), mode, async () => assert.fail('storage must not run'));
  for (const response of await Promise.all([
    call(url, 'c'.repeat(64), env), call(url.replace('persama.my.id', 'example.test'), env.KATALIS_STUDENT_TOKEN, env),
    call(url, env.KATALIS_STUDENT_TOKEN, { ...env, VERCEL_ENV: 'preview' }),
  ])) {
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
  const malformed = await call(url, env.KATALIS_STUDENT_TOKEN, env);
  assert.equal(malformed.status, 200);
  assert.equal(malformed.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await malformed.json(), { status: 'invalid-fields' });
});

test('registration always runs once the production student config exists', async () => {
  const { registrationResponse } = await import('../src/lib/katalis-registration-http.ts');
  const call = async (input, operation) => (await registrationResponse(new Request(url, {
    method: 'POST', headers: { Authorization: `Bearer ${env.KATALIS_STUDENT_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, session }),
  }), env, operation)).json();
  assert.deepEqual(await call({ action: 'submit', slug: 'lomba-contoh' }, async (_config, envelope, intake, decisions) => {
    assert.equal(intake, true);
    assert.equal(decisions, true);
    assert.equal(envelope.action, 'submit');
    return { status: 'closed' };
  }), { status: 'closed' });
  assert.deepEqual(await call({ action: 'list' }, async (_config, envelope, intake, decisions) => {
    assert.equal(intake, true);
    assert.equal(decisions, true);
    assert.deepEqual(envelope, { action: 'list', session });
    return { status: 'listed', entries: [] };
  }), { status: 'listed', entries: [] });
});

test('JSON cap checks streamed bytes and accepts a valid 30-stage result larger than 4 KB', async () => {
  const { registrationResponse } = await import('../src/lib/katalis-registration-http.ts');
  const body = {
    action: 'submit', slug: 'lomba-contoh', session, name: 'Nama Siswa', group: 'XIII-E2', scheduleRevision: 'uji-1',
    result: { status: 'unknown', dates: Array.from({ length: 30 }, (_, index) => ({
      name: `Nama tahap yang cukup panjang untuk keperluan pengujian nomor ${index + 1}`,
      date: null, status: 'unknown', reason: 'Tanggal tahap ini belum diumumkan oleh penyelenggara lomba.',
    })) },
  };
  const call = (raw, length) => registrationResponse(new Request(url, {
    method: 'POST', headers: { Authorization: `Bearer ${env.KATALIS_STUDENT_TOKEN}`, 'Content-Type': 'application/json', ...length }, body: raw,
  }), env, async (_config, envelope) => {
    assert.deepEqual(envelope.submission?.result, body.result);
    return { status: 'closed' };
  });
  const raw = JSON.stringify(body);
  assert.ok(Buffer.byteLength(raw) > 4096);
  assert.deepEqual(await (await call(raw)).json(), { status: 'closed' });
  assert.deepEqual(await (await call(raw + ' '.repeat(32768), { 'Content-Length': String(raw.length) })).json(), { status: 'invalid-fields' });
  assert.deepEqual(await (await call('{')).json(), { status: 'invalid-fields' });
});

test('application accepts exact group IDs and discards any caller-supplied student name', async () => {
  const { parseSubmission } = await import('../src/lib/katalis-registration-policy.ts');
  const body = {
    name: '  Aisyah Nur-Syifa  ', group: 'XII-G2', scheduleRevision: null,
    result: { status: 'conflict', dates: [{ name: 'Final', date: '2099-02-01', status: 'conflict', reason: 'lab', id: 145 }], private: true },
  };
  assert.deepEqual(parseSubmission(body), {
    group: 'XII-G2', scheduleRevision: null,
    result: { status: 'conflict', dates: [{ name: 'Final', date: '2099-02-01', status: 'conflict', reason: 'lab' }] },
  });
  for (const group of ['XI-G2', 'XIII-F1', 'XII-G3', 'xii-g2', ' XII-G2', 'XII-G2\n']) assert.equal(parseSubmission({ ...body, group }), null);
  assert.deepEqual(parseSubmission({ ...body, name: undefined }), parseSubmission(body));
  assert.equal(parseSubmission({ ...body, scheduleRevision: undefined }), null);
  assert.equal(parseSubmission({ ...body, result: { ...body.result, dates: [{ ...body.result.dates[0], date: '2099-02-29' }] } }), null);
});

test('open requires a complete published school competition, verified reviewer assignment, official deadline and valid stages', async () => {
  const { openRegistrationDeadline } = await import('../src/lib/katalis-registration-policy.ts');
  const entry = {
    slug: 'lomba-contoh', sourceUrl: 'https://organizer.example.test/lomba', _status: 'published', registrationMode: 'sekolah',
    title: 'Judul', category: 'Kategori', summary: 'Ringkasan', description: 'Deskripsi', organizer: 'Penyelenggara', requirements: 'Syarat',
    registrationDeadline: '2026-12-03', applicationDeadline: '2026-12-03T09:27', applicationReviewer: 2,
    attendanceStages: [{ name: 'Penyisihan', date: null }],
  };
  const cutoff = Date.parse('2026-12-03T01:27:00Z');
  assert.equal(openRegistrationDeadline(entry, cutoff - 1), '2026-12-03T09:27');
  assert.equal(openRegistrationDeadline(entry, cutoff), null);
  for (const change of [
    { slug: 'oktan-itb-2027' }, { slug: 'uji-pengajuan-sekolah' }, { registrationMode: 'mandiri' },
    { _status: 'draft' }, { applicationDeadline: '2026-12-04T00:00' }, { applicationDeadline: '2026-12-03T24:00' },
    { applicationDeadline: null }, { applicationReviewer: null }, { sourceUrl: 'http://bad.test' }, { attendanceStages: [] }, { summary: '' },
  ]) assert.equal(openRegistrationDeadline({ ...entry, ...change }, cutoff - 1), null);
});

test('catalog projection hides OKTAN and publishes only an open WITA application deadline', async () => {
  const { projectCatalogEntry } = await import('../src/lib/katalis-catalog-entry.ts');
  const entry = {
    slug: 'lomba-contoh', sourceUrl: 'https://organizer.example.test/lomba', _status: 'published', registrationMode: 'sekolah',
    title: 'Judul', category: 'Kategori', summary: 'Ringkasan', description: 'Deskripsi', organizer: 'Penyelenggara', requirements: 'Syarat',
    registrationDeadline: '2099-01-10', applicationDeadline: '2099-01-10T09:27', applicationReviewer: 2,
    attendanceStages: [{ name: 'Penyisihan', date: '' }],
  };
  const published = projectCatalogEntry(entry, { application: false, registration: true });
  assert.equal(published.applicationDeadline, '2099-01-10T09:27');
  const legacy = projectCatalogEntry({ ...entry, registrationMode: 'mandiri', registrationUrl: 'https://example.test/daftar' }, { application: false, registration: true });
  assert.equal(legacy.registrationMode, 'sekolah');
  assert.equal(legacy.registrationUrl, null);
  assert.equal(legacy.applicationDeadline, undefined);
  assert.deepEqual(published.attendanceStages, [{ name: 'Penyisihan', date: null }]);
  assert.equal(Object.hasOwn(published, 'applicationReviewer'), false);
  assert.equal(Object.hasOwn(projectCatalogEntry({ ...entry, applicationReviewer: null }, { application: false, registration: true }), 'applicationDeadline'), false);
  assert.equal(Object.hasOwn(projectCatalogEntry(entry, { application: false, registration: false }), 'applicationDeadline'), false);
  assert.equal(projectCatalogEntry({ ...entry, slug: 'oktan-itb-2027' }, { application: false, registration: true }), null);
  assert.equal(projectCatalogEntry({ ...entry, slug: 'uji-pengajuan-sekolah' }, { application: false, registration: true }), null);
  assert.equal(projectCatalogEntry({ ...entry, slug: 'uji-pengajuan-sekolah' }, { application: true, registration: false }).slug, 'uji-pengajuan-sekolah');
});

test('hosted admin identity stays protected even when student registration is disabled', async () => {
  const { registrationAccountPolicy } = await import('../src/lib/katalis-registration-account-policy.ts');
  for (const config of [{ ...env, VERCEL_ENV: 'preview' }, { ...env, KATALIS_STUDENT_LIVE: '0' }]) {
    const hostedPolicy = registrationAccountPolicy(config);
    assert.equal(hostedPolicy?.access.update({ req: { user: { id: 1, collection: 'users' } }, id: 2 }), false);
  }
  const policy = registrationAccountPolicy(env);
  const req = { user: { id: 2, collection: 'users' } };
  assert.equal(policy.access.update({ req, id: '2' }), true);
  assert.equal(policy.access.update({ req, id: '1' }), false);
  assert.deepEqual(policy.access.update({ req }), { id: { equals: 2 } });
  assert.equal(policy.access.update({ req: { user: null }, id: 2 }), false);
  assert.equal(policy.access.delete({ req, id: 1 }), false);
  for (const operation of ['forgotPassword', 'resetPassword', 'unlock']) {
    assert.throws(() => policy.hooks.beforeOperation[0]({ operation, req }), { name: 'Forbidden' });
  }
});

test('publisher settings reject reopening OKTAN and deadlines beyond the official date', async () => {
  const { registrationSettingError } = await import('../src/lib/katalis-registration-policy.ts');
  const entry = { slug: 'lomba-contoh', registrationMode: 'sekolah', registrationDeadline: '2099-01-10' };
  assert.equal(registrationSettingError({ ...entry, applicationDeadline: '2099-01-10T23:59', applicationReviewer: 1 }), null);
  assert.equal(registrationSettingError({ ...entry, applicationDeadline: null, applicationReviewer: null }), null);
  assert.equal(registrationSettingError({ ...entry, slug: 'oktan-itb-2027', applicationDeadline: '2099-01-10T09:00', applicationReviewer: 1 })?.field, 'applicationDeadline');
  assert.equal(registrationSettingError({ ...entry, applicationDeadline: '2099-01-11T00:00', applicationReviewer: 1 })?.field, 'applicationDeadline');
  assert.equal(registrationSettingError({ ...entry, applicationDeadline: '2099-01-10T09:00', applicationReviewer: null })?.field, 'applicationReviewer');
});

test('publisher saves school deadlines from stale forms and gets Indonesian field errors for invalid settings', async t => {
  for (const [key, value] of Object.entries(env)) {
    const before = process.env[key];
    process.env[key] = value;
    t.after(() => { if (before === undefined) delete process.env[key]; else process.env[key] = before; });
  }
  const { KatalisLomba } = await import('../src/collections/KatalisLomba.ts');
  const save = KatalisLomba.hooks.beforeChange[0];
  const data = { slug: 'lomba-contoh', registrationMode: 'sekolah', registrationDeadline: '2099-01-10',
    applicationDeadline: '2099-01-10T09:00', applicationReviewer: 2 };
  const req = { payload: { findByID: async ({ id }) => id === 1 ? { id: 1 } : null } };
  const stale = { ...data, registrationMode: 'mandiri', registrationUrl: 'https://example.test/daftar',
    applicationReviewer: 1, registrationDeadline: '2026-12-17', applicationDeadline: '2026-12-16T12:42' };
  const normalize = KatalisLomba.hooks.beforeValidate[0];
  const normalized = await normalize({ data: stale, operation: 'create' });
  const saved = await save({ data: normalized, req });
  assert.equal(saved.registrationMode, 'sekolah');
  assert.equal(saved.applicationDeadline, '2026-12-16T12:42');
  assert.ok(!saved.registrationUrl);
  const edit = await normalize({ data: { title: 'Revisi' }, operation: 'update', originalDoc: stale });
  assert.equal(edit.registrationMode, 'sekolah');
  assert.equal(edit.registrationUrl, stale.registrationUrl);
  await assert.rejects(() => save({ data: { ...saved, applicationDeadline: '2026-12-18T12:42' }, req }), error =>
    error.data.errors[0].path === 'applicationDeadline' && error.message.startsWith('Tenggat internal'));
  await assert.rejects(async () => save({ data, req }), error =>
    error.name === 'ValidationError' && error.data.errors[0].path === 'applicationReviewer');
  assert.deepEqual(await save({ data: { ...data, applicationReviewer: 1 }, req }), { ...data, applicationReviewer: 1 });
});
