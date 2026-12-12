import { DefaultTemplate } from "@payloadcms/next/templates";
import { SetStepNav } from "@payloadcms/ui";
import { redirect } from "next/navigation";
import type { AdminViewServerProps } from "payload";

import { studentConfig } from "@/lib/katalis-student-access";

type Laporan = Record<string, number | string>;

function bacaLaporan(encoded: string | string[] | undefined): Laporan | null {
  const value = typeof encoded === "string" ? encoded : encoded?.[0];
  if (!value || value.length > 4000) return null;
  try {
    const decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    return decoded && typeof decoded === "object" ? decoded as Laporan : null;
  } catch {
    return null;
  }
}

const LABEL: Record<string, string> = {
  pages: "halaman", attendanceTables: "tabel absensi", nonAttendancePages: "halaman lain",
  studentRows: "baris siswa", wrappedNameLines: "baris nama panjang",
  duplicateNisRows: "NIS ganda", tableTotalErrors: "total JK tak cocok",
  extractionFailures: "halaman gagal dibaca",
};

export default async function ImporSiswaAdmin({ initPageResult, params, searchParams, user }: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult;
  if (!req.user || !user) redirect("/admin/login?redirect=%2Fadmin%2Fimpor-siswa");
  const settings = studentConfig();
  const laporan = bacaLaporan(searchParams?.lapor);
  const hasil = typeof laporan?.hasil === "string" ? laporan.hasil : "";

  return (
    <DefaultTemplate i18n={req.i18n} locale={locale} params={params} payload={req.payload}
      permissions={permissions} req={req} searchParams={searchParams} user={user} visibleEntities={visibleEntities}>
      <SetStepNav nav={[{ label: "Data siswa" }]} />
      <div className="persama-admin-storage">
        <header className="persama-admin-storage-head">
          <div>
            <h1>Data siswa</h1>
            <p>Unggah daftar siswa untuk menambah akun baru dan melengkapi nama. NIS yang sudah terdaftar tidak diubah; siswa yang tidak ada di berkas tidak dihapus.</p>
          </div>
        </header>

        {hasil === "ok" && (
          <p id="hasil-impor" tabIndex={-1} role="status">
            Selesai: {laporan?.siswa} siswa dibaca — {laporan?.baru} akun baru, {laporan?.terisi} nama dilengkapi,
            {" "}{laporan?.sudah} sudah punya nama.
          </p>
        )}
        {hasil === "tidak-valid" && (
          <p id="hasil-impor" tabIndex={-1} role="alert">
            Berkas ditolak: ada baris yang tidak sah (NIS kosong/ganda, urutan nomor terputus, atau total L/P tidak cocok).
            Perbaiki berkasnya lalu unggah lagi. Tidak ada data yang berubah.
          </p>
        )}
        {hasil === "berkas" && (
          <p id="hasil-impor" tabIndex={-1} role="alert">Berkas tidak didukung. Gunakan PDF daftar hadir atau CSV/TSV dengan kolom NIS dan NAMA.</p>
        )}
        {hasil === "terlalu-besar" && (
          <p id="hasil-impor" tabIndex={-1} role="alert">Berkas terlalu besar (maksimum 15 MB).</p>
        )}
        {hasil === "kosong" && (
          <p id="hasil-impor" tabIndex={-1} role="alert">Tidak ada baris siswa yang terbaca dari berkas ini.</p>
        )}
        {hasil === "konfirmasi" && (
          <p id="hasil-impor" tabIndex={-1} role="alert">Centang dulu konfirmasi bahwa berkas boleh diunggah.</p>
        )}
        {hasil === "galat" && (
          <p id="hasil-impor" tabIndex={-1} role="alert">Pengunggahan gagal. Coba lagi nanti.</p>
        )}
        {laporan && Object.keys(LABEL).length > 0 && hasil === "ok" && (
          <p>
            {Object.entries(LABEL)
              .filter(([key]) => typeof laporan[key] === "number" && (laporan[key] as number) > 0)
              .map(([key, label]) => `${label}: ${laporan[key]}`)
              .join(" · ")}
          </p>
        )}

        {settings ? (
          <form method="post" action="/api/admin/impor-siswa" encType="multipart/form-data"
            aria-label="Unggah daftar siswa">
            <p>
              <label htmlFor="berkas-siswa">Berkas daftar siswa (PDF, CSV, atau TSV)</label><br />
              <input id="berkas-siswa" name="berkas" type="file" accept=".pdf,.csv,.tsv,.txt" required />
            </p>
            <p>
              <label>
                <input type="checkbox" name="konfirmasi" value="ya" required />{" "}
                Berkas ini daftar siswa resmi dan boleh diunggah.
              </label>
            </p>
            <button type="submit" className="persama-admin-storage-link">Unggah daftar siswa</button>
          </form>
        ) : (
          <p role="note">Layanan data siswa belum aktif di lingkungan ini.</p>
        )}
      </div>
    </DefaultTemplate>
  );
}
