import config from "@payload-config";
import { getPayload } from "payload";

import { studentConfig, studentDigest } from "@/lib/katalis-student-access";
import { studentPool } from "@/lib/katalis-student-store";
import { parseBlocked, parseRosterCsv, parseRosterPdf, type RosterReport, type RosterStudent } from "@/lib/katalis-roster-parse";

const MAX_BYTES = 15_000_000;
const FILE_SUFFIX = /\.(pdf|csv|tsv|txt)$/i;
const BATCH = 250;

function kembali(laporan: Record<string, number | string>) {
  const query = new URLSearchParams({ lapor: Buffer.from(JSON.stringify(laporan)).toString("base64url") });
  return new Response(null, {
    status: 303,
    headers: { Location: `/admin/impor-siswa?${query}`, "Cache-Control": "no-store" },
  });
}

async function upsertStudents(
  pool: ReturnType<typeof studentPool>,
  digests: readonly (readonly [string, string])[],
) {
  let baru = 0;
  for (let start = 0; start < digests.length; start += BATCH) {
    const batch = digests.slice(start, start + BATCH);
    const values = batch.map((_, i) => `($${2 * i + 1}::text, $${2 * i + 2}::text)`).join(", ");
    const { rows } = await pool.query<{ baru: number }>(`
      WITH input(digest, name) AS (VALUES ${values}), ins AS (
        INSERT INTO katalis_private.student AS siswa (nis_digest, official_name)
          SELECT digest, name FROM input
          ON CONFLICT (nis_digest) DO UPDATE
            SET official_name = COALESCE(siswa.official_name, EXCLUDED.official_name)
          RETURNING (xmax = 0) AS inserted
      )
      SELECT count(*) FILTER (WHERE inserted)::int AS baru FROM ins`, batch.flat());
    baru += rows[0]?.baru ?? 0;
  }
  return { baru };
}

/**
 * Unggah daftar siswa (PDF daftar hadir atau CSV/TSV ber kolom NIS + NAMA).
 * NIS baru masuk sebagai akun siswa; nama diisi hanya untuk akun yang belum
 * punya nama. NIS mentah tidak pernah disimpan — hanya digest HMAC-nya.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return new Response(null, { status: 403 });
  try {
    if (new URL(origin).host !== host) return new Response(null, { status: 403 });
  } catch {
    return new Response(null, { status: 403 });
  }
  const length = Number(request.headers.get("content-length"));
  if (!Number.isSafeInteger(length) || length < 1 || length > MAX_BYTES) {
    return kembali({ hasil: "terlalu-besar" });
  }

  const payload = await getPayload({ config });
  const { user } = await payload.auth({ headers: request.headers });
  if (!user) return new Response(null, { status: 303, headers: { Location: "/admin/login?redirect=%2Fadmin%2Fimpor-siswa" } });

  const settings = studentConfig();
  if (!settings) return new Response(null, { status: 404 });

  let form: FormData | null = null;
  try {
    form = await request.formData();
  } catch {
    return kembali({ hasil: "galat" });
  }
  const file = form?.get("berkas");
  if (!(file instanceof File) || file.size < 1 || file.size > MAX_BYTES || !FILE_SUFFIX.test(file.name)) {
    return kembali({ hasil: "berkas" });
  }
  if (form?.get("konfirmasi") !== "ya") {
    return kembali({ hasil: "konfirmasi" });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength !== file.size) return kembali({ hasil: "galat" });

  let parsed: { students: RosterStudent[]; report: RosterReport };
  try {
    parsed = /\.pdf$/i.test(file.name)
      ? await parseRosterPdf(bytes)
      : parseRosterCsv(new TextDecoder("utf-8", { fatal: false }).decode(bytes));
  } catch (error) {
    payload.logger.error({ err: error, msg: "impor-siswa parse failed" });
    return kembali({ hasil: "galat" });
  }
  if (parseBlocked(parsed.report)) {
    return kembali({ hasil: "tidak-valid", ...parsed.report });
  }
  if (parsed.students.length === 0) return kembali({ hasil: "kosong", ...parsed.report });

  const digests = parsed.students.map(student =>
    [studentDigest(settings.key, "nis", student.nis), student.name] as const);
  try {
    const pool = studentPool(settings);
    const { rows } = await pool.query<{ before: number }>(
      `SELECT count(*)::int AS before FROM katalis_private.student
       WHERE nis_digest = ANY($1::text[]) AND official_name IS NOT NULL`,
      [digests.map(([digest]) => digest)]);
    const namedBefore = rows[0]?.before ?? 0;
    const { baru } = await upsertStudents(pool, digests);
    const { rows: after } = await pool.query<{ after: number }>(
      `SELECT count(*)::int AS after FROM katalis_private.student
       WHERE nis_digest = ANY($1::text[]) AND official_name IS NOT NULL`,
      [digests.map(([digest]) => digest)]);
    const namedAfter = after[0]?.after ?? 0;
    return kembali({
      hasil: "ok", siswa: parsed.students.length,
      baru, terisi: namedAfter - namedBefore, sudah: namedBefore,
      ...parsed.report,
    });
  } catch (error) {
    payload.logger.error({ err: error, msg: "impor-siswa failed" });
    return kembali({ hasil: "galat" });
  }
}
