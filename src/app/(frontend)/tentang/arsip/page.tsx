import type { Metadata } from "next";
import Link from "next/link";

import { KeadaanKosong } from "@/components/site/ui";
import styles from "@/components/site/site.module.css";
import { ambilDaftarPeriode, ambilPeriodeAktif } from "@/lib/content";

import arsip from "./arsip.module.css";

export const metadata: Metadata = {
  title: "Arsip kepengurusan",
  description:
    "Daftar periode kepengurusan PERSAMA SMK-SMAK Makassar. Periode aktif ditandai.",
};

export default async function ArsipPage() {
  const [periode, aktif] = await Promise.all([
    ambilDaftarPeriode(),
    ambilPeriodeAktif(),
  ]);

  return (
    <>
      <h1 className={arsip.judul}>Arsip kepengurusan</h1>
      <p className={arsip.pengantar}>
        Setiap periode menyimpan struktur pengurus inti dan divisinya sendiri.
        Event dan e-tabloid lama tetap tersedia di halaman masing-masing.
      </p>

      <div className={arsip.isi}>
        {periode.length > 0 ? (
          <ol className={arsip.daftar} role="list" aria-label="Daftar periode">
            {periode.map((item) => {
              const tahun = `${item.tahunMulai}–${item.tahunSelesai}`;
              const nama = item.nama.trim();
              const namaSamaDenganTahun = nama.replace(/\s*[-–—/]\s*/g, "–") === tahun;
              return (
                <li key={item.id}>
                  <Link
                    className={arsip.baris}
                    href={`/tentang/arsip/${item.id}`}
                  >
                    <div className={arsip.periode}>
                      <span className={arsip.tahun}>{tahun}</span>
                      {item.aktif && (
                        <span className={arsip.aktif}>Periode aktif</span>
                      )}
                    </div>
                    {(!namaSamaDenganTahun || item.keterangan) && (
                      <div className={arsip.keterangan}>
                        {!namaSamaDenganTahun && (
                          <p><strong>{nama}</strong></p>
                        )}
                        {item.keterangan && <p>{item.keterangan}</p>}
                      </div>
                    )}
                    <svg
                      className={arsip.panah}
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M4 12h15m-6-6 6 6-6 6" />
                    </svg>
                  </Link>
                </li>
              );
            })}
          </ol>
        ) : (
          <KeadaanKosong
            judul="Belum ada periode"
            teks="Admin dapat membuat periode kepengurusan pertama lewat panel admin. Setelah itu, arsip akan tampil di sini."
            aksiHref="/tentang"
            aksiLabel="Kembali ke Tentang PERSAMA"
            jenis="umum"
          />
        )}
      </div>

      {aktif && !periode.some((item) => item.id === aktif.id && item.aktif) ? (
        <p className={styles.small}>
          Periode bawaan saat ini: <strong>{aktif.nama}</strong>.
        </p>
      ) : null}
    </>
  );
}
