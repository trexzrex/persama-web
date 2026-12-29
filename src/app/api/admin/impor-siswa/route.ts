import config from "@payload-config";
import { getPayload } from "payload";
import type { PoolClient } from "pg";

import { studentConfig, studentDigest } from "@/lib/katalis-student-access";
import { studentPool } from "@/lib/katalis-student-store";
import { encryptNis } from "@/lib/katalis-directory";
import { parseBlocked, parseRosterCsv, parseRosterExcel, parseRosterPdf, type RosterReport, type RosterStudent } from "@/lib/katalis-roster-parse";

const MAX_BYTES = 15_000_000;
const FILE_SUFFIX = /\.(pdf|csv|tsv|txt|xlsx)$/i;
const BATCH = 250;

function kembali(laporan: Record<string, number | string>) {
  const query = new URLSearchParams({ lapor: Buffer.from(JSON.stringify(laporan)).toString("base64url") });
  return new Response(null, {
    status: 303,
    headers: { Location: `/admin/impor-siswa?${query}`, "Cache-Control": "no-store" },
  });
}

async function upsertStudents(
  client: PoolClient,
  entries: readonly (readonly [string, string, string, string | null])[],
) {
  let baru = 0;
  for (let start = 0; start < entries.length; start += BATCH) {
    const batch = entries.slice(start, start + BATCH);
    const values = batch.map((row, i) => `(${row.map((_, j) => `$${4*i+j+1}::text`).join(',')})`).join(',');
    const { rows } = await client.query<{ baru: number }>(`
      WITH input(digest, name, encrypted, school_class) AS (VALUES ${values}), ins AS (
        INSERT INTO katalis_private.student AS siswa (nis_digest, official_name, nis_encrypted, school_class)
          SELECT digest, name, encrypted, school_class FROM input
          ON CONFLICT (nis_digest) DO UPDATE
            SET official_name = COALESCE(siswa.official_name, EXCLUDED.official_name),
                school_class = COALESCE(EXCLUDED.school_class, siswa.school_class),
                nis_encrypted = COALESCE(siswa.nis_encrypted, EXCLUDED.nis_encrypted)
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
 * punya nama. Simpan HMAC untuk login dan salinan terenkripsi untuk daftar admin.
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
    if (/\.xlsx$/i.test(file.name)) parsed = await parseRosterExcel(bytes);
    else if (/\.pdf$/i.test(file.name)) parsed = await parseRosterPdf(bytes);
    else parsed = parseRosterCsv(new TextDecoder("utf-8", { fatal: false }).decode(bytes));
  } catch {
    payload.logger.error("impor-siswa parse failed");
    return kembali({ hasil: "galat" });
  }
  if (parseBlocked(parsed.report)) {
    return kembali({ hasil: "tidak-valid", ...parsed.report });
  }
  if (parsed.students.length === 0) return kembali({ hasil: "kosong", ...parsed.report });

  try {
    const entries = parsed.students.map(student => {
      const digest = studentDigest(settings.key, "nis", student.nis);
      return [digest, student.name, encryptNis(settings.key, digest, student.nis), student.schoolClass ?? null] as const;
    }).sort(([a], [b]) => a.localeCompare(b));
    const client = await studentPool(settings).connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
      const { rows } = await client.query<{ before: number }>(
        `SELECT count(*)::int AS before FROM katalis_private.student
         WHERE nis_digest = ANY($1::text[]) AND official_name IS NOT NULL`,
        [entries.map(([digest]) => digest)]);
      const sudah = rows[0]?.before ?? 0;
      const { baru } = await upsertStudents(client, entries);
      await client.query("COMMIT");
      return kembali({ hasil: "ok", siswa: entries.length, baru, terisi: entries.length - sudah, sudah, ...parsed.report });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch {
    payload.logger.error("impor-siswa failed");
    return kembali({ hasil: "galat" });
  }
}
