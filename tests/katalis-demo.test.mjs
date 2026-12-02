import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('./katalis-') && !specifier.endsWith('.ts')) return next(`${specifier}.ts`, context);
  if (specifier.startsWith('@/lib/katalis-')) return next(new URL(`../src/lib/${specifier.slice(6)}.ts`, import.meta.url).href, context);
  return next(specifier, context);
} });

const token = 'a'.repeat(64);
const key = 'b'.repeat(64);

test('public demo stays closed without its own flags and credentials', async () => {
  const { demoEnabled } = await import('../src/lib/katalis-demo.ts');
  assert.equal(demoEnabled({ KATALIS_DEMO: '1', KATALIS_DEMO_TOKEN: token, KATALIS_DEMO_KEY: key }), true);
  for (const override of [
    { KATALIS_DEMO: '' }, { KATALIS_DEMO: '0' }, { KATALIS_DEMO_TOKEN: '' },
    { KATALIS_DEMO_KEY: '' }, { KATALIS_DEMO_KEY: token }, { KATALIS_DEMO_TOKEN: 'x'.repeat(64) },
  ]) {
    assert.equal(demoEnabled({ KATALIS_DEMO: '1', KATALIS_DEMO_TOKEN: token, KATALIS_DEMO_KEY: key, ...override }), false);
  }
});

test('demo endpoint rejects disabled requests and malformed bodies before touching data', async () => {
  const { postDemo } = await import('../src/lib/katalis-demo.ts');
  const body = JSON.stringify({ action: 'login', nis: '00017001', password: '00017001' });
  const request = (authorization) => new Request('https://persama.my.id/api/katalis/demo', {
    method: 'POST',
    headers: { authorization: `Bearer ${authorization}`, 'content-type': 'application/json' },
    body,
  });

  delete process.env.KATALIS_DEMO;
  assert.equal((await postDemo(request(token))).status, 404);

  process.env.KATALIS_DEMO = '1';
  process.env.KATALIS_DEMO_TOKEN = token;
  process.env.KATALIS_DEMO_KEY = key;
  assert.equal((await postDemo(request('c'.repeat(64)))).status, 404);

  const plain = new Request('https://persama.my.id/api/katalis/demo', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'text/plain' }, body,
  });
  assert.equal((await postDemo(plain)).status, 400);

  delete process.env.KATALIS_DEMO;
});

test('demo groups are limited to the fictional set', async () => {
  const { isDemoGroup } = await import('../src/lib/katalis-demo.ts');
  assert.equal(isDemoGroup('demo-a'), true);
  assert.equal(isDemoGroup('demo-z'), false);
  assert.equal(isDemoGroup(null), false);
});
