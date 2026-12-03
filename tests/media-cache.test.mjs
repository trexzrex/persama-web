import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alamatMedia } from '../src/lib/media.ts';

const updatedAt = '2026-12-03T21:24:55.909Z';
const media = {
  id: 1,
  mimeType: 'image/png',
  updatedAt,
  url: 'https://media.persama.my.id/foto anggota.png',
  sizes: { thumbnail: { url: '/api/media/file/foto-480x480.png' } },
};
const versi = encodeURIComponent(updatedAt);

test('a saved edit changes the public image URL without changing the stored file path', () => {
  const sebelum = alamatMedia({ ...media, updatedAt: '2026-12-03T21:23:51.000Z' });
  const sesudah = alamatMedia(media);
  assert.notEqual(sesudah, sebelum);
  assert.equal(sesudah, `${media.url}?v=${versi}`);
  assert.equal(alamatMedia(media), sesudah);
});

test('uses the first available rendition and versions the original fallback too', () => {
  assert.equal(alamatMedia(media, 'hero', 'thumbnail'), `${media.sizes.thumbnail.url}?v=${versi}`);
  assert.equal(alamatMedia(media, 'hero', 'kartu'), `${media.url}?v=${versi}`);
});

test('preserves other query values and a fragment while replacing the version', () => {
  assert.equal(
    alamatMedia({ ...media, url: '/api/media/file/foto.png?download=1&v=lama#foto' }),
    `/api/media/file/foto.png?download=1&v=${versi}#foto`,
  );
});

test('keeps document links, legacy URLs and empty media relations usable', () => {
  assert.equal(alamatMedia({ ...media, mimeType: 'application/pdf', url: '/tabloid.pdf' }), '/tabloid.pdf');
  assert.equal(alamatMedia({ ...media, updatedAt: undefined }), media.url);
  assert.equal(alamatMedia({ ...media, url: null }), null);
  assert.equal(alamatMedia(1), null);
  assert.equal(alamatMedia(null), null);
});
