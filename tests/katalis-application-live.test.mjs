import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith("./katalis-") && !specifier.endsWith(".ts")) return next(`${specifier}.ts`, context);
  if (specifier.startsWith("@/lib/katalis-")) return next(new URL(`../src/lib/${specifier.slice(6)}.ts`, import.meta.url).href, context);
  return next(specifier, context);
} });

test("the retired flag cannot open the fixture API in production", async t => {
  const token = "a".repeat(64);
  for (const [key, value] of Object.entries({
    NODE_ENV: "production", VERCEL_ENV: "production", VERCEL: "1",
    KATALIS_APPLICATION_TEST: "1", KATALIS_STUDENT_LIVE: "1",
    KATALIS_LOCAL_APPLICATION: "0", KATALIS_LOCAL_STUDENT: "0",
    KATALIS_STUDENT_TOKEN: token, KATALIS_STUDENT_KEY: "b".repeat(64),
    KATALIS_STUDENT_DATABASE_URI: "postgresql://fixture@unused.supabase.com:5432/postgres",
    KATALIS_STUDENT_DB_CA: "unused",
  })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const { studentConfig } = await import("../src/lib/katalis-student-access.ts");
  const { POST } = await import("../src/app/api/katalis/v1/pengajuan/route.ts");
  assert.equal(studentConfig()?.origin, "https://persama.my.id");
  const response = await POST(new Request("https://persama.my.id/api/katalis/v1/pengajuan", {
    method: "POST",
    headers: { Host: "persama.my.id", Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "status", slug: "uji-pengajuan-sekolah", session: "" }),
  }));
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});
