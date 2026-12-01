import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authorizeCatalog, productionCatalogEnabled } from '../src/lib/katalis-catalog-access.ts';

const secret = 'b'.repeat(64);
const prod = { NODE_ENV: 'production', VERCEL_ENV: 'production', KATALIS_CATALOG_TOKEN: secret };

test('catalog requires its own credential in Production and is disabled in other builds', () => {
  assert.equal(productionCatalogEnabled(prod), true);
  assert.equal(authorizeCatalog(`Bearer ${secret}`, prod), true);
  assert.equal(authorizeCatalog(null, prod), false);
  assert.equal(authorizeCatalog(`Bearer ${'a'.repeat(64)}`, prod), false);
  for (const env of [{ ...prod, VERCEL_ENV: 'preview' }, { ...prod, KATALIS_CATALOG_TOKEN: 'invalid' }, {}]) {
    assert.equal(productionCatalogEnabled(env), false);
    assert.equal(authorizeCatalog(`Bearer ${secret}`, env), false);
  }
});
