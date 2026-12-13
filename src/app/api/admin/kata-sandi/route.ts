import config from "@payload-config";
import { getPayload } from "payload";

import { studentConfig } from "@/lib/katalis-student-access";
import { studentPool } from "@/lib/katalis-student-store";

function kembali(location: string) {
  return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
}

/**
 * Kembalikan kata sandi siswa ke NIS. Hanya admin yang sudah masuk.
 * Reset menutup semua sesi siswa; akun yang belum pernah mengganti tetap utuh.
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
  if (!Number.isSafeInteger(length) || length < 1 || length > 2048) {
    return new Response(null, { status: 400 });
  }

  const payload = await getPayload({ config });
  const { user } = await payload.auth({ headers: request.headers });
  if (!user) return kembali("/admin/login?redirect=%2Fadmin%2Fimpor-siswa");

  const settings = studentConfig();
  if (!settings) return new Response(null, { status: 404 });

  let form: FormData | null = null;
  try {
    form = await request.formData();
  } catch {
    return new Response(null, { status: 400 });
  }
  const id = form?.get("siswa");
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return kembali("/admin/impor-siswa?sandi=tidak-ada");
  }
  if (form?.get("konfirmasi") !== "ya") {
    return kembali("/admin/impor-siswa?sandi=galat");
  }

  try {
    const { rows } = await studentPool(settings).query<{ changed: number }>(
      `WITH target AS (
         UPDATE katalis_private.student SET password_hash = NULL
         WHERE id = $1 AND enabled AND NULLIF(password_hash, '') IS NOT NULL RETURNING id
       ), removed AS (
         DELETE FROM katalis_private.session WHERE student_id IN (SELECT id FROM target)
       )
       SELECT count(*)::int AS changed FROM target`,
      [id],
    );
    const changed = rows[0]?.changed ?? 0;
    return kembali(`/admin/impor-siswa?sandi=${changed ? "reset" : "tidak-ada"}`);
  } catch {
    payload.logger.error("kata-sandi reset failed");
    return kembali("/admin/impor-siswa?sandi=galat");
  }
}
