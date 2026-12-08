import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { KartuDivisi, KartuOrang } from "@/components/site/cards";
import { KeadaanKosong } from "@/components/site/ui";
import styles from "@/components/site/site.module.css";
import {
  ambilDivisi,
  ambilPengurus,
  ambilPeriodeById,
} from "@/lib/content";
import { ringkasanDivisi } from "@/lib/divisi";
import { kanonik } from "@/lib/seo";

type Props = {
  params: Promise<{ periode: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { periode } = await params;
  const id = Number(periode);
  if (!Number.isInteger(id)) return { title: "Arsip kepengurusan" };
  const data = await ambilPeriodeById(id);
  if (!data) return { title: "Arsip kepengurusan" };
  return {
    title: `Kepengurusan ${data.nama}`,
    alternates: kanonik(`/tentang/arsip/${data.id}`),
    description: `Struktur pengurus inti dan divisi PERSAMA periode ${data.nama}.`,
  };
}

export default async function ArsipPeriodePage({ params }: Props) {
  const { periode: kode } = await params;
  const id = Number(kode);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const periode = await ambilPeriodeById(id);
  if (!periode) notFound();

  const [inti, divisi, pengurus] = await Promise.all([
    ambilPengurus(periode.id, { kelompok: ["pengurus_inti"] }),
    ambilDivisi(periode.id),
    ambilPengurus(periode.id),
  ]);

  return (
    <>
      <nav className={styles.breadcrumb} aria-label="Remah roti">
        <Link href="/tentang">Tentang PERSAMA</Link>
        <span aria-hidden="true">/</span>
        <Link href="/tentang/arsip">Arsip kepengurusan</Link>
        <span aria-hidden="true">/</span>
        <span>Kepengurusan {periode.nama}</span>
      </nav>

      <p className={styles.eyebrow}>Arsip</p>
      <h1 className={styles.title} style={{ maxWidth: "20ch" }}>
        Kepengurusan {periode.nama}
      </h1>
      <div className={styles.detailMeta}>
        <span>
          {periode.tahunMulai}–{periode.tahunSelesai}
        </span>
        {periode.aktif ? (
          <span className={`${styles.badge} ${styles.badgeRuby}`}>
            Periode aktif
          </span>
        ) : (
          <span className={`${styles.badge} ${styles.badgeSoft}`}>Arsip</span>
        )}
      </div>
      {periode.keterangan ? (
        <p className={styles.lead} style={{ marginTop: "var(--sp-16)" }}>
          {periode.keterangan}
        </p>
      ) : null}

      {inti.length === 0 && divisi.length === 0 ? (
        <section className={styles.section} aria-labelledby="judul-arsip-kosong">
          <h2 id="judul-arsip-kosong" className={styles.sectionTitle}>
            Struktur periode ini
          </h2>
          <div style={{ marginTop: "var(--sp-16)" }}>
            <KeadaanKosong
              judul="Arsip periode ini belum diisi"
              teks={`Data pengurus inti dan divisi periode ${periode.nama} belum tersedia.`}
              aksiHref="/tentang/arsip"
              aksiLabel="Lihat periode lain"
              jenis="umum"
            />
          </div>
        </section>
      ) : (
        <>
      <section className={styles.section} aria-labelledby="judul-inti-arsip">
        <div className={styles.sectionHead}>
          <h2 id="judul-inti-arsip" className={styles.sectionTitle}>
            Pengurus inti
          </h2>
          {periode.aktif ? (
            <Link className={styles.textLink} href="/inti-persama">
              Lihat struktur lengkap →
            </Link>
          ) : null}
        </div>
        <div className={styles.people}>
          {inti.length > 0 ? (
            inti.map((orang) => <KartuOrang key={orang.id} orang={orang} />)
          ) : (
            <p className={styles.small}>Data pengurus inti periode ini belum ada.</p>
          )}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="judul-divisi-arsip">
        <h2 id="judul-divisi-arsip" className={styles.sectionTitle}>
          Divisi
        </h2>
        <div
          className={`${styles.grid} ${styles.grid3}`}
          style={{ marginTop: "var(--sp-16)" }}
        >
          {divisi.length > 0 ? (
            divisi.map((item) => {
              const ringkas = ringkasanDivisi(pengurus, item.id);
              return (
                <KartuDivisi
                  key={item.id}
                  divisi={item}
                  koordinator={ringkas.koordinator}
                  jumlahAnggota={ringkas.jumlahAnggota}
                />
              );
            })
          ) : (
            <p className={styles.small}>Data divisi periode ini belum ada.</p>
          )}
        </div>
      </section>
        </>
      )}

      <Link className={styles.textLink} href="/tentang/arsip">
        ← Kembali ke daftar periode
      </Link>
    </>
  );
}
