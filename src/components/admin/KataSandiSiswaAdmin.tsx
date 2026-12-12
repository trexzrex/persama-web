import { DefaultTemplate } from "@payloadcms/next/templates";
import { SetStepNav } from "@payloadcms/ui";
import { notFound, redirect } from "next/navigation";
import type { AdminViewServerProps } from "payload";

import { STUDENT_NIS, studentConfig, studentDigest } from "@/lib/katalis-student-access";
import { studentPool } from "@/lib/katalis-student-store";

const path = "/admin/kata-sandi-siswa";

type Found = { name: string | null; hasPassword: boolean };

export default async function KataSandiSiswaAdmin({ initPageResult, params, searchParams, user }: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult;
  if (!req.user || !user) redirect("/admin/login?redirect=%2Fadmin%2Fkata-sandi-siswa");
  const settings = studentConfig();
  if (!settings) notFound();

  const requested = searchParams?.nis;
  const nis = typeof requested === "string" && STUDENT_NIS.test(requested) ? requested : "";
  let found: Found | null = null;
  let unavailable = false;
  if (nis) {
    try {
      const { rows } = await studentPool(settings).query<Found>(
        `SELECT official_name AS name,
                (password_hash IS NOT NULL AND password_hash <> '') AS "hasPassword"
         FROM katalis_private.student
         WHERE nis_digest = $1 AND enabled`,
        [studentDigest(settings.key, "nis", nis)],
      );
      found = rows[0] ?? null;
    } catch (error) {
      // Production may not have official_name yet (schema predates the name
      // import). Fall back to a lookup without it instead of failing hard.
      try {
        const { rows } = await studentPool(settings).query<Found>(
          `SELECT NULL::text AS name,
                  (password_hash IS NOT NULL AND password_hash <> '') AS "hasPassword"
           FROM katalis_private.student
           WHERE nis_digest = $1 AND enabled`,
          [studentDigest(settings.key, "nis", nis)],
        );
        found = rows[0] ?? null;
      } catch (retryError) {
        req.payload.logger.error({ err: retryError, msg: "kata-sandi-siswa lookup failed" });
        unavailable = true;
      }
      if (!found && !(error instanceof Error && "code" in error && (error as { code?: string }).code === "42703")) {
        req.payload.logger.error({ err: error, msg: "kata-sandi-siswa lookup failed" });
      }
    }
  }
  const result = searchParams?.hasil;

  return (
    <DefaultTemplate i18n={req.i18n} locale={locale} params={params} payload={req.payload}
      permissions={permissions} req={req} searchParams={searchParams} user={user} visibleEntities={visibleEntities}>
      <SetStepNav nav={[{ label: "Kata sandi siswa" }]} />
      <div className="persama-admin-storage">
        <header className="persama-admin-storage-head">
          <div>
            <h1>Kata sandi siswa</h1>
            <p>Hanya untuk siswa yang lupa kata sandinya sendiri. Akun yang belum pernah mengganti sandi tidak perlu direset.</p>
          </div>
        </header>

        <form method="get" action={path} aria-label="Cari siswa berdasarkan NIS">
          <p>
            <label htmlFor="nis-siswa">NIS siswa</label><br />
            <input id="nis-siswa" name="nis" type="text" inputMode="numeric" pattern="[0-9]{1,20}"
              maxLength={20} defaultValue={nis} required />
          </p>
          <button type="submit" className="persama-admin-storage-link">Cari siswa</button>
        </form>

        {result === "reset" && (
          <p id="hasil-kata-sandi" tabIndex={-1} role="status">Kata sandi dikembalikan ke NIS. Semua sesi siswa sudah ditutup.</p>
        )}
        {result === "tidak-ada" && (
          <p id="hasil-kata-sandi" tabIndex={-1} role="alert">NIS tidak ditemukan atau akun siswa nonaktif.</p>
        )}
        {result === "galat" && (
          <p id="hasil-kata-sandi" tabIndex={-1} role="alert">Kata sandi belum bisa diubah. Coba lagi.</p>
        )}
        {unavailable && <p role="alert">Database siswa belum bisa dibaca. Coba lagi nanti.</p>}
        {nis && !found && !unavailable && !result && (
          <p role="status">NIS {nis} tidak ditemukan atau akun siswa nonaktif.</p>
        )}

        {found && (
          <section>
            <h2 className="persama-admin-storage-judul">{found.name ?? "Nama belum tercatat"}</h2>
            <p>NIS {nis}</p>
            <p>{found.hasPassword
              ? "Siswa sudah memakai kata sandi sendiri."
              : "Siswa masih memakai NIS sebagai kata sandi. Tidak perlu reset."}</p>
            {found.hasPassword && (
              <form method="post" action="/api/admin/kata-sandi" aria-label={`Kembalikan kata sandi NIS ${nis} ke NIS`}>
                <input type="hidden" name="nis" value={nis} />
                <p>Sandi dikembalikan ke NIS dan semua sesi siswa ditutup. Setelah itu siswa masuk lagi dengan NIS.</p>
                <label>
                  <input type="checkbox" name="konfirmasi" value="ya" required />{" "}
                  Saya sudah memastikan identitas siswa.
                </label><br />
                <button type="submit" className="persama-admin-storage-link">Kembalikan sandi ke NIS</button>
              </form>
            )}
          </section>
        )}
      </div>
    </DefaultTemplate>
  );
}
