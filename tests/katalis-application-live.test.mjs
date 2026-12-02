import assert from "node:assert/strict";
import { test } from "node:test";

const live = {
  NODE_ENV: "production", VERCEL_ENV: "production",
  KATALIS_APPLICATION_TEST: "1", KATALIS_STUDENT_LIVE: "1",
};

function setEnv(values) {
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

const { applicationLiveEnabled, applicationRequestAllowed } = await import("../src/lib/katalis-local.ts");

function request(origin, host) {
  return new Request(`${origin}/api/katalis/v1/pengajuan`, { method: "POST", headers: { host } });
}

test("production application flow is opt-in and never reuses the local flag", () => {
  setEnv(live);
  assert.equal(applicationLiveEnabled(), true);
  assert.equal(applicationLiveEnabled({ ...live, KATALIS_APPLICATION_TEST: undefined }), false);
  assert.equal(applicationLiveEnabled({ ...live, KATALIS_STUDENT_LIVE: undefined }), false);
  assert.equal(applicationLiveEnabled({ ...live, KATALIS_LOCAL_APPLICATION: "1" }), false);
  assert.equal(applicationLiveEnabled({ ...live, NODE_ENV: "development" }), false);
});

test("production application requests only come from the Webpersama origin", () => {
  setEnv(live);
  assert.equal(applicationRequestAllowed(request("https://persama.my.id", "persama.my.id")), true);
  assert.equal(applicationRequestAllowed(request("https://persama.my.id", "evil.test")), false);
  assert.equal(applicationRequestAllowed(request("https://evil.test", "persama.my.id")), false);
});
