import { DefaultTemplate } from "@payloadcms/next/templates";
import { SetStepNav } from "@payloadcms/ui";
import { redirect } from "next/navigation";
import type { AdminViewServerProps } from "payload";

import BerkasSiswaField from "@/components/admin/BerkasSiswaField";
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

const RINCIAN: [string, string][] = [
  ["pages", "halaman"],
  ["attendanceTables", "tabel absensi"],
  ["nonAttendancePages", "halaman lain"],
  ["studentRows", "baris siswa"],
  ["wrappedNameLines", "nama panjang"],
];

export default async function ImporSiswaAdmin({ initPageResult, params, searchParams, user }: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult;
  if (!req.user || !user) redirect("/admin/login?redirect=%2Fadmin%2Fimpor-siswa");
  const settings = studentConfig();
  const laporan = bacaLaporan(searchParams?.lapor);
  const hasil = typeof laporan?.hasil === "string" ? laporan.hasil : "";
  const angka = (key: string) => typeof laporan?.[key] === "number" ? laporan[key] as number : 0;

  return (
    <DefaultTemplate i18n={req.i18n} locale={locale} params={params} payload={req.payload}
      permissions={permissions} req={req} searchParams={searchParams} user={user} visibleEntities={visibleEntities}>
      <SetStepNav nav={[{ label: "Data siswa" }]} />
      <div className="persama-admin-storage persama-impor">
        <header className="persama-impor-kepala">
          <div className="persama-impor-kepala-teks">
            <p className="persama-impor-eyebrow">KATALIS · Data siswa</p>
            <h1>Tambahkan siswa dari daftar kelas</h1>
            <p>
              Unggah daftar hadir atau daftar siswa. Sistem membaca NIS dan nama, membuat akun untuk NIS baru,
              dan melengkapi nama yang belum tercatat — tanpa mengubah data yang sudah ada.
            </p>
          </div>
          <span className={`persama-impor-status${settings ? " is-aktif" : ""}`}>
            {settings ? "Layanan aktif" : "Layanan nonaktif"}
          </span>
        </header>

        {hasil === "ok" && (
          <section className="persama-impor-hasil" aria-labelledby="hasil-impor" tabIndex={-1}>
            <h2 id="hasil-impor" className="persama-impor-hasil-judul">
              <span aria-hidden="true">✓</span> Berkas berhasil diproses
            </h2>
            <div className="persama-impor-statistik">
              <article>
                <small>Siswa dibaca</small>
                <strong>{angka("siswa")}</strong>
              </article>
              <article>
                <small>Akun baru</small>
                <strong>{angka("baru")}</strong>
              </article>
              <article>
                <small>Nama dilengkapi</small>
                <strong>{angka("terisi")}</strong>
              </article>
              <article>
                <small>Sudah punya nama</small>
                <strong>{angka("sudah")}</strong>
              </article>
            </div>
            <ul className="persama-impor-rincian" aria-label="Rincian pembacaan berkas">
              {RINCIAN.filter(([key]) => angka(key) > 0).map(([key, label]) => (
                <li key={key}><strong>{angka(key)}</strong> {label}</li>
              ))}
            </ul>
          </section>
        )}

        {hasil === "tidak-valid" && (
          <section id="hasil-impor" tabIndex={-1} role="alert" className="persama-impor-galau">
            <strong>Berkas ditolak — belum ada data yang berubah.</strong>
            <p>
              Ada baris yang tidak sah: NIS kosong atau ganda, urutan nomor terputus, nama tidak lengkap,
              atau total L/P tidak cocok dengan tabel. Perbaiki berkasnya lalu unggah ulang.
            </p>
            <ul className="persama-impor-rincian">
              {RINCIAN.filter(([key]) => angka(key) > 0).map(([key, label]) => (
                <li key={key}><strong>{angka(key)}</strong> {label}</li>
              ))}
            </ul>
          </section>
        )}

        {hasil === "berkas" && (
          <p id="hasil-impor" tabIndex={-1} role="alert" className="persama-impor-galau">
            <strong>Jenis berkas tidak didukung.</strong> Gunakan PDF daftar hadir atau CSV/TSV dengan kolom NIS dan NAMA.
          </p>
        )}
        {hasil === "terlalu-besar" && (
          <p id="hasil-impor" tabIndex={-1} role="alert" className="persama-impor-galau">
            <strong>Berkas terlalu besar.</strong> Maksimum 15 MB.
          </p>
        )}
        {hasil === "kosong" && (
          <p id="hasil-impor" tabIndex={-1} role="alert" className="persama-impor-galau">
            <strong>Tidak ada siswa yang terbaca.</strong> Pastikan berkas memuat tabel absensi atau kolom NIS dan NAMA.
          </p>
        )}
        {hasil === "konfirmasi" && (
          <p id="hasil-impor" tabIndex={-1} role="alert" className="persama-impor-galau">
            <strong>Konfirmasi belum dicentang.</strong> Centang dulu sebelum mengunggah.
          </p>
        )}
        {hasil === "galat" && (
          <p id="hasil-impor" tabIndex={-1} role="alert" className="persama-impor-galau">
            <strong>Pengunggahan gagal.</strong> Coba lagi beberapa saat lagi.
          </p>
        )}

        {settings ? (
          <form method="post" action="/api/admin/impor-siswa" encType="multipart/form-data"
            className="persama-impor-form" aria-label="Unggah daftar siswa">
            <BerkasSiswaField />
            <label className="persama-impor-konfirmasi">
              <input type="checkbox" name="konfirmasi" value="ya" required />
              <span>Berkas ini daftar siswa resmi dan boleh diunggah ke akun KATALIS.</span>
            </label>
            <div className="persama-impor-aksi">
              <button type="submit" className="persama-impor-kirim">Unggah dan proses</button>
              <small>Biasanya selesai dalam beberapa detik. Bisa diulang kapan saja tanpa data ganda.</small>
            </div>
          </form>
        ) : (
          <p role="note" className="persama-impor-galau">
            <strong>Layanan data siswa belum aktif.</strong> Hubungi pengelola situs untuk mengaktifkannya.
          </p>
        )}

        <section className="persama-impor-alur" aria-labelledby="alur-impor">
          <h2 id="alur-impor">Cara kerja</h2>
          <ol>
            <li>
              <span aria-hidden="true">1</span>
              <div><strong>Berkas dibaca</strong><p>Setiap baris dicek: NIS enam digit, nama lengkap, tanpa duplikat, total L/P cocok.</p></div>
            </li>
            <li>
              <span aria-hidden="true">2</span>
              <div><strong>Akun dicocokkan</strong><p>NIS baru dibuatkan akun. Siswa lama tidak diganggu, siswa yang tidak ada di berkas tidak dihapus.</p></div>
            </li>
            <li>
              <span aria-hidden="true">3</span>
              <div><strong>Nama dilengkapi</strong><p>Nama hanya diisi untuk akun yang belum punya nama, lalu ringkasan hasil ditampilkan di sini.</p></div>
            </li>
          </ol>
        </section>
      </div>
    </DefaultTemplate>
  );
}
