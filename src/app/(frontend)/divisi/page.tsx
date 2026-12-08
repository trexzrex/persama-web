import type { Metadata } from "next";
import Link from "next/link";

import { DivisiPublik, HalamanPublik, PembukaHalaman } from "@/components/site/HalamanPublik";
import { KeadaanKosong } from "@/components/site/ui";
import styles from "@/components/site/site.module.css";
import { ambilDivisi, ambilPengurus, ambilPeriodeAktif } from "@/lib/content";
import { ringkasanDivisi } from "@/lib/divisi";
import { kanonik } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Divisi",
  alternates: kanonik("/divisi"),
  description:
    "Tujuh divisi PERSAMA SMK-SMAK Makassar: Humas, Diklat, Dana dan Usaha, Kerohanian Islam, Kerohanian Kristen, Seni dan Olahraga, Pemerhati Lingkungan.",
};

export default async function DivisiPage() {
  const periode = await ambilPeriodeAktif();
  const [divisi, pengurus] = await Promise.all([
    ambilDivisi(periode?.id),
    ambilPengurus(periode?.id),
  ]);

  return (
    <HalamanPublik jenis="divisi">
      <PembukaHalaman judul="Divisi PERSAMA" keterangan={periode?.nama ? `Periode ${periode.nama}` : undefined}>
        <p>Tugas, koordinator, anggota, dan program kerja setiap divisi PERSAMA.</p>
      </PembukaHalaman>

      <section className={styles.section} aria-label="Daftar divisi">
        {divisi.length > 0 ? (
          <div className={`${styles.grid} ${styles.grid3}`}>
            {divisi.map((item) => {
              const ringkas = ringkasanDivisi(pengurus, item.id);
              return (
                <DivisiPublik
                  key={item.id}
                  divisi={item}
                  koordinator={ringkas.koordinator}
                  jumlahAnggota={ringkas.jumlahAnggota}
                />
              );
            })}
          </div>
        ) : (
          <KeadaanKosong
            judul="Data divisi belum tersedia"
            teks="Admin belum mengisi divisi untuk periode aktif. Setelah diisi, tujuh kartu divisi akan tampil di sini."
            aksiHref="/tentang"
            aksiLabel="Kenali PERSAMA"
            jenis="umum"
          />
        )}
      </section>

      <section className={styles.sectionTight} aria-label="Kepengurusan">
        <div className={styles.callout}>
          <div>
            <p className={styles.calloutTitle}>Kenali orang di balik divisi.</p>
            <p className={styles.small}>
              Lihat pengurus inti periode ini, atau telusuri struktur periode
              sebelumnya di arsip.
            </p>
          </div>
          <div className={styles.calloutAksi}>
            <Link
              className={`${styles.button} ${styles.buttonSecondary}`}
              href="/inti-persama"
            >
              Kenali INTI PERSAMA →
            </Link>
            <Link
              className={`${styles.button} ${styles.buttonSecondary}`}
              href="/tentang/arsip"
            >
              Arsip kepengurusan →
            </Link>
          </div>
        </div>
      </section>
    </HalamanPublik>
  );
}
