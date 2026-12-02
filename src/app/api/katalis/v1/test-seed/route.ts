import config from "@payload-config";
import { getPayload } from "payload";
import { timingSafeEqual } from "node:crypto";

import { APPLICATION_DEADLINE, APPLICATION_ORGANIZER_DEADLINE, APPLICATION_STAGES } from "@/lib/katalis-application-fixture";
import { APPLICATION_SLUG } from "@/lib/katalis-local";
import { studentConfig, studentDigest } from "@/lib/katalis-student-access";
import { studentPool } from "@/lib/katalis-student-store";

// One-off, secret-guarded seeding for the private production test. Remove this
// route and its token once the test accounts exist.
const TOKEN = /^[0-9a-f]{64}$/;
const TEST_NIS = ["00017001", "00017002", "00017003", "00017004"];

const DDL = `
CREATE SCHEMA IF NOT EXISTS katalis_private;
REVOKE ALL ON SCHEMA katalis_private FROM PUBLIC;
CREATE TABLE IF NOT EXISTS katalis_private.student (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nis_digest text NOT NULL UNIQUE CHECK (nis_digest ~ '^[0-9a-f]{64}$'),
  password_hash text,
  enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS katalis_private.session (
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  student_id uuid NOT NULL REFERENCES katalis_private.student(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '8 hours'
);
CREATE TABLE IF NOT EXISTS katalis_private.throttle (
  bucket text NOT NULL,
  time_window bigint NOT NULL,
  attempts integer NOT NULL,
  PRIMARY KEY (bucket, time_window)
);
CREATE TABLE IF NOT EXISTS katalis_private.application_fixture (
  contest_slug text PRIMARY KEY,
  internal_deadline date NOT NULL,
  reviewer_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS katalis_private.application_receipt (
  student_id uuid NOT NULL REFERENCES katalis_private.student(id) ON DELETE CASCADE,
  contest_slug text NOT NULL,
  class_group text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('conflict', 'unknown', 'clear')),
  stages jsonb NOT NULL CHECK (jsonb_typeof(stages) = 'array'),
  contest_revision timestamptz NOT NULL,
  schedule_revision text NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (student_id, contest_slug)
);
CREATE TABLE IF NOT EXISTS katalis_private.application_test_student (
  student_id uuid PRIMARY KEY REFERENCES katalis_private.student(id) ON DELETE CASCADE,
  nis_label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE katalis_private.student ENABLE ROW LEVEL SECURITY;
ALTER TABLE katalis_private.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE katalis_private.throttle ENABLE ROW LEVEL SECURITY;
ALTER TABLE katalis_private.application_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE katalis_private.application_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE katalis_private.application_test_student ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA katalis_private FROM PUBLIC;
`;

function reply(status: number, data: unknown = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function authorized(header: string | null) {
  const expected = process.env.KATALIS_APPLICATION_SEED_TOKEN;
  if (!expected || !TOKEN.test(expected) || !header?.startsWith("Bearer ")) return false;
  const given = header.slice(7);
  return TOKEN.test(given) && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

async function seed() {
  const settings = studentConfig();
  if (!settings) throw new Error("Student service is not configured.");
  const client = await studentPool(settings).connect();
  try {
    await client.query("BEGIN");
    await client.query(DDL);

    const digests = TEST_NIS.map((nis) => studentDigest(settings.key, "nis", nis));
    const taken = await client.query<{ count: string }>(
      `SELECT count(*) FROM katalis_private.student AS student
       WHERE student.nis_digest = ANY($1::text[]) AND NOT EXISTS (
         SELECT 1 FROM katalis_private.application_test_student AS test WHERE test.student_id = student.id)`, [digests]);
    if (Number(taken.rows[0]?.count ?? 0) > 0) throw new Error("A test NIS already belongs to a real account.");

    await client.query(
      `INSERT INTO katalis_private.student (nis_digest) SELECT unnest($1::text[])
       ON CONFLICT (nis_digest) DO NOTHING`, [digests]);
    await client.query(
      `INSERT INTO katalis_private.application_test_student (student_id, nis_label)
       SELECT student.id, label FROM unnest($1::text[], $2::text[]) AS input(digest, label)
       JOIN katalis_private.student AS student ON student.nis_digest = input.digest
       ON CONFLICT (student_id) DO UPDATE SET nis_label = EXCLUDED.nis_label`, [digests, TEST_NIS]);

    const reviewer = await client.query<{ id: number }>(
      `SELECT id FROM public.users
       WHERE id = COALESCE(
         (SELECT id FROM public.users WHERE email = $1 LIMIT 1),
         (SELECT id FROM public.users ORDER BY id LIMIT 1))`, [process.env.KATALIS_APPLICATION_REVIEWER_EMAIL ?? ""]);
    if (!reviewer.rows[0]) throw new Error("No reviewer account exists.");

    const payload = await getPayload({ config });
    const existing = await payload.find({
      collection: "katalis-lomba", where: { slug: { equals: APPLICATION_SLUG } }, draft: true, limit: 1, overrideAccess: true,
    });
    const data = {
      slug: APPLICATION_SLUG, title: "Uji Pengajuan Sekolah", category: "Simulasi",
      summary: "Lomba fiktif untuk menguji pengajuan lewat sekolah.",
      description: "Uji coba internal KATALIS. Tidak ada pendaftaran atau kegiatan nyata.",
      organizer: "Panitia Uji KATALIS", requirements: "Hanya akun uji yang diberikan pengelola.",
      sourceUrl: "https://example.test/uji-pengajuan-sekolah", registrationMode: "sekolah",
      registrationDeadline: APPLICATION_ORGANIZER_DEADLINE, attendanceStages: APPLICATION_STAGES, _status: "published",
    } as const;
    if (existing.docs[0]) {
      await payload.update({ collection: "katalis-lomba", id: existing.docs[0].id, data, draft: false, overrideAccess: true });
    } else {
      await payload.create({ collection: "katalis-lomba", data, draft: false, overrideAccess: true });
    }

    await client.query(
      `INSERT INTO katalis_private.application_fixture (contest_slug, internal_deadline, reviewer_id)
       VALUES ($1, $2, $3) ON CONFLICT (contest_slug) DO UPDATE
       SET internal_deadline = EXCLUDED.internal_deadline, reviewer_id = EXCLUDED.reviewer_id`,
      [APPLICATION_SLUG, APPLICATION_DEADLINE, reviewer.rows[0].id]);
    await client.query("COMMIT");
    return { status: "ok", students: TEST_NIS, reviewer: reviewer.rows[0].id, contest: APPLICATION_SLUG };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function cleanup() {
  const settings = studentConfig();
  if (!settings) throw new Error("Student service is not configured.");
  const client = await studentPool(settings).connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `DELETE FROM katalis_private.student WHERE id IN (SELECT student_id FROM katalis_private.application_test_student)`);
    await client.query(`DROP TABLE IF EXISTS katalis_private.application_test_student`);
    await client.query(`DELETE FROM katalis_private.application_fixture WHERE contest_slug = $1`, [APPLICATION_SLUG]);
    await client.query(`DROP SCHEMA IF EXISTS katalis_demo CASCADE`);
    const payload = await getPayload({ config });
    const existing = await payload.find({
      collection: "katalis-lomba", where: { slug: { equals: APPLICATION_SLUG } }, draft: true, limit: 1, overrideAccess: true,
    });
    if (existing.docs[0]) await payload.delete({ collection: "katalis-lomba", id: existing.docs[0].id, overrideAccess: true });
    await client.query("COMMIT");
    return { status: "ok", removed: "test accounts, fixture, contest, katalis_demo" };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function POST(request: Request) {
  if (process.env.KATALIS_APPLICATION_TEST !== "1" || !authorized(request.headers.get("authorization"))) return reply(404);
  let action: unknown;
  try {
    action = (await request.json() as { action?: unknown }).action;
  } catch {
    return reply(400, { status: "invalid" });
  }
  if (action === "drop-demo") {
    const settings = studentConfig();
    if (!settings) return reply(500, { status: "error" });
    const client = await studentPool(settings).connect();
    try {
      await client.query(`DROP SCHEMA IF EXISTS katalis_demo CASCADE`);
      return reply(200, { status: "ok", dropped: "katalis_demo" });
    } finally {
      client.release();
    }
  }
  if (action !== "seed" && action !== "cleanup") return reply(400, { status: "invalid" });
  try {
    return reply(200, action === "seed" ? await seed() : await cleanup());
  } catch (error) {
    return reply(500, { status: "error", message: error instanceof Error ? error.message : "unknown" });
  }
}
