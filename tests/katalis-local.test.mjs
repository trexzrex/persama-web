import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const fixtureUri = "postgresql://katalis_fixture@127.0.0.1:55431/katalis_catalog_test?sslmode=disable";

function checkMode(overrides) {
  // Only load the configuration guard; this test never opens a database connection.
  return spawnSync(process.execPath, [
    "--input-type=module",
    "--eval",
    'import { catalogEnabled } from "./src/lib/katalis-local.ts"; console.log(catalogEnabled());',
  ], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: "development", KATALIS_LOCAL_CATALOG: "1", DATABASE_URI: fixtureUri, ...overrides },
  });
}

test("local catalog rejects unsafe configuration instead of falling back to the regular database", () => {
  const missingUri = checkMode({ DATABASE_URI: "" });
  const wrongUri = checkMode({ DATABASE_URI: "postgresql://localhost:5432/non_fixture" });
  for (const result of [missingUri, wrongUri]) {
    assert.equal(result.status, 1);
    assert.match(result.stderr, /DATABASE_URI.*katalis_catalog_test/);
  }

  const production = checkMode({ NODE_ENV: "production" });
  assert.equal(production.status, 1);
  assert.match(production.stderr, /development/);
});

test("fixture mode enables the catalog; an unset flag leaves ordinary Webpersama mode alone", () => {
  const enabled = checkMode({});
  assert.equal(enabled.status, 0, enabled.stderr);
  assert.equal(enabled.stdout.trim(), "true");

  const disabled = checkMode({ DATABASE_URI: "", KATALIS_LOCAL_CATALOG: "" });
  assert.equal(disabled.status, 0, disabled.stderr);
  assert.equal(disabled.stdout.trim(), "false");
});
