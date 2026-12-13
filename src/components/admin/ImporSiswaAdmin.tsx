import { DefaultTemplate } from "@payloadcms/next/templates";
import { SetStepNav } from "@payloadcms/ui";
import { redirect } from "next/navigation";
import type { AdminViewServerProps } from "payload";

import BerkasSiswaField from "@/components/admin/BerkasSiswaField";
import DaftarSiswa from "@/components/admin/DaftarSiswa";
import { decryptNis } from "@/lib/katalis-directory";
import type { DirectoryStudent } from "@/lib/katalis-directory-page";
import { studentConfig } from "@/lib/katalis-student-access";
import { studentPool } from "@/lib/katalis-student-store";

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

const ANGKA: [string, string][] = [
  ["siswa", "Siswa dibaca"],
  ["baru", "Akun baru"],
  ["terisi", "Nama diisi"],
  ["sudah", "Sudah punya nama"],
];

const RINCIAN: [string, string][] = [
  ["pages", "halaman"],
  ["attendanceTables", "tabel absensi"],
  ["studentRows", "baris siswa"],
  ["wrappedNameLines", "nama bersambung"],
];

const PEMERIKSAAN = [
  ["blankNisRows", "NIS kosong"],
  ["malformedNisRows", "Format NIS salah"],
  ["malformedStudentRows", "Baris siswa tidak valid"],
  ["rowNumberErrors", "Urutan nomor terputus"],
  ["duplicateNisRows", "NIS ganda"],
  ["tableTotalErrors", "Total L/P tidak cocok"],
  ["extractionFailures", "Bagian berkas tidak terbaca"],
] as const;

function Galat({ judul, isi }: { judul: string; isi: string }) {
  return (
    <div id="hasil-impor" tabIndex={-1} role="alert" className="persama-impor-galau">
      <strong>{judul}</strong>
      <p>{isi}</p>
    </div>
  );
}

export default async function ImporSiswaAdmin({ initPageResult, params, searchParams, user }: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult;
  if (!req.user || !user) redirect("/admin/login?redirect=%2Fadmin%2Fimpor-siswa");
  const settings = studentConfig();
  const laporan = bacaLaporan(searchParams?.lapor);
  const unggah = searchParams?.tampilan === "unggah" || laporan !== null;
  let students: DirectoryStudent[] | null = null;
  if (settings && !unggah) {
    try {
      const { rows } = await studentPool(settings).query<{
        id: string; digest: string; encrypted: string | null; name: string | null; enabled: boolean; canReset: boolean;
      }>(`SELECT id, nis_digest AS digest, nis_encrypted AS encrypted, official_name AS name, enabled,
                 enabled AND NULLIF(password_hash, '') IS NOT NULL AS "canReset"
          FROM katalis_private.student`);
      students = rows.map(({ id, digest, encrypted, name, enabled, canReset }) => ({
        id, name, enabled, canReset, nis: decryptNis(settings.key, digest, encrypted),
      }));
    } catch {
      req.payload.logger.error("daftar siswa lookup failed");
    }
  }
  const hasil = typeof laporan?.hasil === "string" ? laporan.hasil : "";
  const jumlah = (key: string) => {
    const value = laporan?.[key];
    return typeof value === "number" ? value : 0;
  };
  const angka = (key: string) => jumlah(key).toLocaleString("id-ID");
  const rincian = RINCIAN
    .filter(([key]) => jumlah(key) > 0)
    .map(([key, label]) => `${angka(key)} ${label}`)
    .join(", ");
  const gagal = PEMERIKSAAN.filter(([key]) => jumlah(key) > 0);

  return (
    <DefaultTemplate i18n={req.i18n} locale={locale} params={params} payload={req.payload}
      permissions={permissions} req={req} searchParams={searchParams} user={user} visibleEntities={visibleEntities}>
      <SetStepNav nav={[{ label: "Data siswa" }]} />
      <div className="persama-admin-storage">
        {!unggah ? (
          <>
            {searchParams?.sandi === "reset" && <p role="status">Kata sandi dikembalikan ke NIS. Semua sesi siswa sudah ditutup.</p>}
            {searchParams?.sandi === "tidak-ada" && <p role="status">Akun tidak ditemukan, nonaktif, atau sudah memakai NIS.</p>}
            {searchParams?.sandi === "galat" && <p role="alert">Kata sandi belum bisa direset. Coba lagi.</p>}
            {students ? <DaftarSiswa students={students} /> : (
              <Galat judul="Daftar siswa belum bisa dibuka."
                isi={settings ? "Coba lagi nanti atau hubungi pengelola situs." : "Layanan data siswa belum aktif."} />
            )}
          </>
        ) : (
        <div className="persama-impor">
          <header className="persama-impor-kepala">
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Request a fresh roster after import. */}
            <a className="persama-impor-kembali" href="/admin/impor-siswa">← Kembali ke daftar siswa</a>
            <h1 id="judul-impor">Unggah daftar siswa</h1>
            <p>
              Unggah berkas absensi umum yang memuat NIS dan nama seluruh siswa dari semua kelas.
              Berkas ini dipakai untuk membuat akun KATALIS baru dan melengkapi nama yang masih kosong.
            </p>
          </header>

          {hasil === "ok" && (
            <section className="persama-impor-hasil" aria-labelledby="hasil-impor" tabIndex={-1}>
              <h2 id="hasil-impor">Berkas selesai diproses</h2>
              <dl className="persama-impor-angka">
                {ANGKA.map(([key, label]) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{angka(key)}</dd>
                  </div>
                ))}
              </dl>
              {rincian && <p className="persama-impor-rincian">Terbaca dari {rincian}.</p>}
            </section>
          )}

          {hasil === "tidak-valid" && (
            <div id="hasil-impor" tabIndex={-1} role="alert" className="persama-impor-galau">
              <strong>Berkas ditolak, belum ada data yang berubah.</strong>
              {gagal.length > 0 ? (
                <ul className="persama-impor-pemeriksaan">
                  {gagal.map(([key, label]) => <li key={key}>{label}: {angka(key)}</li>)}
                </ul>
              ) : <p>Tidak ada baris siswa yang terbaca.</p>}
              <p>Perbaiki berkas, lalu unggah ulang.</p>
            </div>
          )}

          {hasil === "berkas" && (
            <Galat judul="Jenis berkas tidak didukung."
              isi="Gunakan PDF daftar hadir, atau CSV/TSV dengan kolom NIS dan NAMA." />
          )}
          {hasil === "terlalu-besar" && <Galat judul="Berkas terlalu besar." isi="Maksimal 15 MB." />}
          {hasil === "kosong" && (
            <Galat judul="Tidak ada siswa yang terbaca."
              isi="Pastikan berkas memuat tabel absensi atau kolom NIS dan NAMA." />
          )}
          {hasil === "konfirmasi" && (
            <Galat judul="Konfirmasi belum dicentang." isi="Centang pernyataan di bawah sebelum mengunggah." />
          )}
          {hasil === "galat" && (
            <Galat judul="Pengunggahan gagal." isi="Coba unggah ulang dalam beberapa saat." />
          )}

          {settings ? (
            <form method="post" action="/api/admin/impor-siswa" encType="multipart/form-data"
              className="persama-impor-form" aria-labelledby="judul-impor">
              <BerkasSiswaField />
              <label className="persama-impor-konfirmasi">
                <input type="checkbox" name="konfirmasi" value="ya" required />
                <span>Berkas ini daftar siswa resmi dan boleh diunggah ke KATALIS.</span>
              </label>
              <div className="persama-impor-aksi">
                <button type="submit" className="persama-impor-kirim">Unggah</button>
              </div>
            </form>
          ) : (
            <p role="note" className="persama-impor-galau">
              <strong>Layanan data siswa belum aktif.</strong>
              Hubungi pengelola situs untuk mengaktifkannya.
            </p>
          )}
        </div>
        )}
      </div>
    </DefaultTemplate>
  );
}
