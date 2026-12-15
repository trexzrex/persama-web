"use client";

import { useState, type FormEvent } from "react";
import { directoryPage, type DirectoryStudent } from "@/lib/katalis-directory-page";
import AdminActionForm from './AdminActionForm';

function ExportContacts({ count }: { count: number }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const format = new FormData(event.currentTarget).get('format') === 'csv' ? 'csv' : 'xlsx';
    setBusy(true);
    setMessage('Menyiapkan kontak…');
    try {
      const response = await fetch(`/api/admin/kontak?format=${format}`, { method: 'POST' });
      if (!response.ok || !response.headers.get('content-disposition')?.includes('attachment')) {
        setMessage(response.status === 403 ? 'Masuk kembali untuk mengunduh kontak.' : 'Kontak belum bisa diunduh. Coba lagi.');
        return;
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = `kontak-katalis.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setMessage('Unduhan dimulai.');
    } catch {
      setMessage('Unduhan terputus. Periksa koneksi lalu coba lagi.');
    } finally {
      setBusy(false);
    }
  }
  return <details className="persama-kontak">
    <summary>Ekspor kontak ({count})</summary>
    <form action="/api/admin/kontak?format=xlsx" method="post" onSubmit={download}>
      <p>Nama dan nomor lengkap semua siswa aktif yang mengisi nomor, termasuk di luar hasil pencarian.</p>
      <label>Format berkas
        <select name="format" disabled={busy}>
          <option value="xlsx">Excel / Google Sheets (.xlsx)</option>
          <option value="csv">CSV (.csv)</option>
        </select>
      </label>
      <button className="persama-impor-kirim" disabled={busy} type="submit">Unduh kontak</button>
      <span role="status">{message}</span>
    </form>
  </details>;
}

export default function DaftarSiswa({ students }: { students: DirectoryStudent[] }) {
  const [cari, setCari] = useState("");
  const [halaman, setHalaman] = useState(1);
  const { students: baris, total, page, pages, start } = directoryPage(students, cari, halaman);
  const belumImpor = students.filter(student => student.nis === null).length;
  const contacts = students.filter(student => student.enabled && student.maskedPhone).length;

  return (
    <section className="persama-daftar-siswa" aria-labelledby="judul-data-siswa">
      <header className="persama-daftar-siswa-kepala">
        <div><h1 id="judul-data-siswa">Data siswa</h1>
        <p>{students.length.toLocaleString("id-ID")} akun siswa KATALIS · {contacts} kontak aktif</p></div>
        {contacts > 0 && <ExportContacts count={contacts} />}
      </header>
      <div className="persama-daftar-siswa-bilah">
        <input type="search" aria-label="Cari NIS atau nama" placeholder="Cari NIS atau nama" maxLength={120}
          value={cari} onChange={event => { setCari(event.target.value); setHalaman(1); }} />
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Keep roster navigation out of the client router cache. */}
        <a className="persama-impor-kirim" href="/admin/impor-siswa?tampilan=unggah">Unggah daftar siswa</a>
      </div>
      {belumImpor > 0 && (
        <p className="persama-daftar-siswa-catatan">
          NIS belum tersimpan untuk {belumImpor.toLocaleString("id-ID")} akun. Unggah ulang berkas absensi resmi untuk melengkapinya.
        </p>
      )}
      <div className="persama-daftar-siswa-tabel">
        <table role="table" aria-label="Daftar siswa, urut dari NIS terkecil">
          <thead><tr><th scope="col" aria-sort="ascending">NIS</th><th scope="col">Nama siswa</th><th scope="col">Telepon</th><th scope="col">Aksi</th></tr></thead>
          <tbody role="rowgroup">
            {baris.map(siswa => (
              <tr role="row" key={siswa.id}>
                <td role="cell" className="persama-daftar-siswa-nis"><span className="persama-daftar-siswa-label">NIS: </span>{siswa.nis ?? "Belum tersimpan"}</td>
                <th scope="row" role="rowheader">{siswa.name ?? "Nama belum tercatat"}
                </th>
                <td role="cell" className="persama-daftar-telepon"><span className="persama-daftar-siswa-label">Telepon </span>{siswa.maskedPhone ?? 'Belum diisi'}</td>
                <td role="cell" className="persama-daftar-siswa-aksi">
                  <details className="persama-daftar-siswa-reset" name="aksi-siswa" onKeyDown={event => {
                    if (event.key === "Escape" && event.currentTarget.open) {
                      event.currentTarget.open = false;
                      event.currentTarget.querySelector("summary")?.focus();
                    }
                  }}>
                    <summary aria-label={`Aksi untuk ${siswa.name ?? (siswa.nis ? `NIS ${siswa.nis}` : "siswa ini")}`}><span aria-hidden="true">⋯</span></summary>
                    <div className="persama-daftar-siswa-sandi">
                      {siswa.canReset ? (
                        <AdminActionForm action="/api/admin/kata-sandi">
                          <input type="hidden" name="siswa" value={siswa.id} />
                          <p>Kata sandi kembali ke NIS dan semua sesi siswa ditutup.</p>
                          <label className="persama-impor-konfirmasi">
                            <input type="checkbox" name="konfirmasi" value="ya" required />
                            <span>Saya sudah memastikan identitas siswa.</span>
                          </label>
                        </AdminActionForm>
                      ) : <p>{siswa.enabled ? "Sandi masih memakai NIS. Tidak perlu reset." : "Akun nonaktif. Sandi tidak bisa direset."}</p>}
                    </div>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {total === 0 && <p className="persama-daftar-siswa-catatan">{cari.trim() ? "Tidak ada siswa yang cocok." : "Belum ada akun siswa."}</p>}
      </div>
      <footer className="persama-daftar-siswa-kaki">
        <span role="status">{total > 0 ? `${start + 1}–${start + baris.length} dari ${total.toLocaleString("id-ID")} siswa` : "0 siswa"}</span>
        {pages > 1 && (
          <nav aria-label="Halaman daftar siswa">
            <button type="button" disabled={page <= 1} onClick={() => setHalaman(page - 1)} aria-label="Halaman sebelumnya">‹</button>
            <span>{page} / {pages}</span>
            <button type="button" disabled={page >= pages} onClick={() => setHalaman(page + 1)} aria-label="Halaman berikutnya">›</button>
          </nav>
        )}
      </footer>
    </section>
  );
}
