import type { Metadata } from "next";
import Link from "next/link";

import { KeadaanKosong } from "@/components/site/ui";
import styles from "@/components/site/site.module.css";
import { ambilDaftarPeriode, ambilPeriodeAktif } from "@/lib/content";
import { kanonik } from "@/lib/seo";

import arsip from "./arsip.module.css";

export const metadata: Metadata = {
  title: "Arsip kepengurusan",
  alternates: kanonik("/tentang/arsip"),
  description:
    "Daftar periode kepengurusan PERSAMA SMK-SMAK Makassar. Periode aktif ditandai.",
};

type Periode = Awaited<ReturnType<typeof ambilDaftarPeriode>>[number];

function CatatanPeriode({ item, ringkasDiHp = false }: { item: Periode; ringkasDiHp?: boolean }) {
  const tahun = `${item.tahunMulai}–${item.tahunSelesai}`;
  const nama = item.nama.trim();
  const namaTersendiri = nama && nama.replace(/\s*[-–—/]\s*/g, "–") !== tahun;

  if (!namaTersendiri && !item.keterangan) return null;

  const ringkasan = item.keterangan?.trim().replace(/\s+/g, " ")
    .replace(/\s*[-–—/]\s*/g, "–").replace(/\.$/, "").toLowerCase();
  const berulang = ringkasDiHp && ringkasan === `kepengurusan persama periode ${tahun}`;

  return (
    <div className={`${arsip.catatan}${berulang && !namaTersendiri ? ` ${arsip.catatanBerulang}` : ""}`}>
      {namaTersendiri && <p><strong>{nama}</strong></p>}
      {item.keterangan && <p className={berulang ? arsip.catatanBerulang : undefined}>{item.keterangan}</p>}
    </div>
  );
}

function Panah() {
  return (
    <svg className={arsip.panah} viewBox="0 0 24 24" aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round"
    >
      <path d="M4 12h15m-6-6 6 6-6 6" />
    </svg>
  );
}

export default async function ArsipPage() {
  const [periode, aktif] = await Promise.all([
    ambilDaftarPeriode(),
    ambilPeriodeAktif(),
  ]);
  const sorotan = aktif?.aktif ? aktif : periode.find((item) => item.aktif);
  const arsipLama = periode.filter((item) => item.id !== sorotan?.id);

  return (
    <div className={sorotan ? arsip.duaKolom : arsip.halaman}>
      <header className={arsip.kepala}>
        <h1 className={arsip.judul}>Arsip kepengurusan</h1>
        <p className={arsip.pengantar}>
          Setiap periode menyimpan struktur pengurus inti dan divisinya sendiri.
          Event dan e-tabloid lama tetap tersedia di halaman masing-masing.
        </p>
      </header>

      {sorotan && (
        <section className={arsip.sampul} aria-labelledby="periode-aktif">
          <h2 id="periode-aktif" className={arsip.aktif}>Periode aktif</h2>
          <p className={arsip.tahunSampul}>
            <span>{sorotan.tahunMulai}</span><span className={arsip.garisTahun}>–</span>
            <span>{sorotan.tahunSelesai}</span>
          </p>
          <CatatanPeriode item={sorotan} ringkasDiHp />
          <Link className={arsip.bukaSampul} href={`/tentang/arsip/${sorotan.id}`}>
            Lihat kepengurusan <Panah />
          </Link>
        </section>
      )}

      {arsipLama.length > 0 && (
        <section className={arsip.riwayat} aria-labelledby="daftar-periode">
          <h2 id="daftar-periode">{sorotan ? "Periode sebelumnya" : "Daftar periode"}</h2>
          <ol className={arsip.daftar} role="list" aria-labelledby="daftar-periode">
            {arsipLama.map((item) => (
              <li key={item.id}>
                <Link className={arsip.baris} href={`/tentang/arsip/${item.id}`}>
                  <span className={arsip.tahun}>{item.tahunMulai}–{item.tahunSelesai}</span>
                  <Panah />
                  <CatatanPeriode item={item} />
                </Link>
              </li>
            ))}
          </ol>
          {!sorotan && aktif && (
            <p className={styles.small}>
              Periode bawaan saat ini: <strong>{aktif.nama}</strong>.
            </p>
          )}
        </section>
      )}

      {!sorotan && arsipLama.length === 0 && (
        <KeadaanKosong
          judul="Belum ada periode"
          teks="Admin dapat membuat periode kepengurusan pertama lewat panel admin. Setelah itu, arsip akan tampil di sini."
          aksiHref="/tentang"
          aksiLabel="Kembali ke Tentang PERSAMA"
          jenis="umum"
        />
      )}
    </div>
  );
}
