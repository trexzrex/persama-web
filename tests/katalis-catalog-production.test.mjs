import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

// Use only with the Production-mode app on loopback and an isolated fixture database.
const base = 'http://127.0.0.1:3114';
const secret = `Bearer ${'b'.repeat(64)}`;
const password = process.env.KATALIS_RELEASE_FIXTURE_PASSWORD;
const catalog = '/api/katalis/v1/lomba';
const collection = '/api/katalis-lomba';

function request(path, { method = 'GET', data, authorization } = {}) {
  return fetch(base + path, {
    method,
    headers: {
      ...(authorization && { Authorization: authorization }),
      ...(data && { 'Content-Type': 'application/json' }),
    },
    body: data && JSON.stringify(data),
    signal: AbortSignal.timeout(15_000),
  });
}

test('Production serves published school-route entries without a registration URL', { skip: !password }, async () => {
  const credentials = { email: 'school-route-fixture@example.test', password };
  let session = await request('/api/users/login', { method: 'POST', data: credentials });
  if (!session.ok) {
    session = await request('/api/users/first-register', {
      method: 'POST', data: { ...credentials, nama: 'Admin Uji KATALIS', kelompok: 'inti' },
    });
  }
  assert.ok(session.ok, `fixture login returned ${session.status}`);
  const authorization = `JWT ${(await session.json()).token}`;
  const slug = `uji-jalur-sekolah-${randomUUID()}`;
  const detail = `${catalog}/${slug}`;
  const draft = await request(`${collection}?draft=true`, {
    method: 'POST', authorization, data: {
      slug, title: 'Simulasi Jalur Sekolah', category: 'Sains', summary: 'Ringkasan uji.',
      description: 'Deskripsi uji.', organizer: 'Panitia Uji', requirements: 'Siswa.',
      sourceUrl: 'https://example.test/info', registrationMode: 'sekolah',
      registrationDeadline: '2026-11-20', attendanceStages: [{ name: 'Final', date: '2026-11-25' }],
      _status: 'draft',
    },
  });
  assert.ok(draft.ok, `fixture draft returned ${draft.status}`);
  const record = `${collection}/${(await draft.json()).doc.id}`;
  try {
    assert.equal((await request(catalog)).status, 401);
    assert.equal((await request(detail)).status, 401);
    const read = path => request(path, { authorization: secret });
    assert.equal((await read(detail)).status, 404);
    assert.ok(!(await (await read(catalog)).json()).entries.some(entry => entry.slug === slug));

    const publish = await request(record, {
      method: 'PATCH', authorization, data: { _status: 'published' },
    });
    assert.ok(publish.ok, `fixture publish returned ${publish.status}`);
    const published = await read(detail);
    assert.equal(published.status, 200);
    const entry = await published.json();
    assert.equal(entry.registrationMode, 'sekolah');
    assert.equal(entry.registrationUrl, null);
    assert.deepEqual(entry.attendanceStages, [{ name: 'Final', date: '2026-11-25' }]);
    assert.equal(Object.hasOwn(entry, '_status'), false);
    const list = await read(catalog);
    assert.equal(list.status, 200);
    assert.deepEqual((await list.json()).entries.find(item => item.slug === slug), entry);

    const unpublish = await request(record, {
      method: 'PATCH', authorization, data: { _status: 'draft' },
    });
    assert.ok(unpublish.ok, `fixture unpublish returned ${unpublish.status}`);
    assert.equal((await read(detail)).status, 404);
    assert.ok(!(await (await read(catalog)).json()).entries.some(item => item.slug === slug));
  } finally {
    const cleanup = await request(record, { method: 'DELETE', authorization });
    assert.ok(cleanup.ok, `fixture cleanup returned ${cleanup.status}`);
  }
});
