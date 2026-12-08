import type { Metadata } from "next";
import Link from "next/link";

import { DivisiPublik, HalamanPublik, IntiPublik, PembukaHalaman } from "@/components/site/HalamanPublik";
import { KeadaanKosong } from "@/components/site/ui";
import styles from "@/components/site/site.module.css";
import { ambilDivisi, ambilPengurus, ambilPeriodeAktif } from "@/lib/content";
import { ringkasanDivisi } from "@/lib/divisi";
import { susunanTim } from "@/lib/susunan-tim";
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

  const inti = pengurus.filter((orang) => orang.kelompok === "pengurus_inti");
  const { pimpinan, tim } = susunanTim(inti);

  return (
    <HalamanPublik jenis="divisi">
      <PembukaHalaman judul="Divisi PERSAMA" keterangan={periode?.nama ? `Periode ${periode.nama}` : undefined}>
        <p>Tugas, koordinator, anggota, dan program kerja setiap divisi PERSAMA.</p>
      </PembukaHalaman>

      <section className={styles.section} aria-label="Kepengurusan dan divisi">
        <div className={`${styles.grid} ${styles.grid3}`}>
          <IntiPublik
            nama="INTI PERSAMA"
            foto={periode?.fotoInti}
            ketua={pimpinan[0] ?? null}
            jumlahAnggota={tim.length}
          />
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
        {divisi.length === 0 ? (
          <KeadaanKosong
            judul="Data divisi belum tersedia"
            teks="Admin belum mengisi divisi untuk periode aktif. Setelah diisi, tujuh kartu divisi akan tampil di sini."
            aksiHref="/tentang"
            aksiLabel="Kenali PERSAMA"
            jenis="umum"
          />
        ) : null}
      </section>

      <section className={styles.sectionTight} aria-label="Arsip kepengurusan">
        <div className={styles.callout}>
          <div>
            <p className={styles.calloutTitle}>Melihat periode sebelumnya?</p>
            <p className={styles.small}>
              Struktur pengurus inti dan divisi tiap periode disimpan di arsip.
            </p>
          </div>
          <Link className={`${styles.button} ${styles.buttonSecondary}`} href="/tentang/arsip">
            Buka arsip kepengurusan
          </Link>
        </div>
      </section>
    </HalamanPublik>
  );
}
