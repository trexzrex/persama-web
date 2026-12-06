import type { Metadata } from "next";
import Link from "next/link";

import { EntriEkskul } from "@/components/site/cards";
import { KeadaanKosong } from "@/components/site/ui";
import styles from "@/components/site/site.module.css";
import { ambilEkstrakurikuler } from "@/lib/content";
import { kanonik } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Ekstrakurikuler",
  alternates: kanonik("/ekstrakurikuler"),
  description:
    "Daftar ekstrakurikuler di SMK-SMAK Makassar yang dikelola PERSAMA. Daftar kegiatan saja, tanpa pendaftaran.",
};

export default async function EkstrakurikulerPage() {
  const ekskul = await ambilEkstrakurikuler();

  return (
    <>
      <h1 className={styles.title} style={{ maxWidth: "18ch" }}>
        Ekstrakurikuler
      </h1>
      <p className={styles.lead} style={{ marginTop: "var(--sp-16)" }}>
        Kegiatan pengembangan minat di luar jam pelajaran PERSAMA. Pendaftaran
        tidak dilakukan lewat situs.
      </p>

      <section className={styles.section} aria-label="Daftar ekstrakurikuler">
        {ekskul.length > 0 ? (
          ekskul.map((item, index) => (
            <EntriEkskul key={item.id} ekskul={item} nomor={index + 1} />
          ))
        ) : (
          <KeadaanKosong
            judul="Data ekstrakurikuler belum diisi"
            teks="Admin dapat menambahkan ekstrakurikuler lewat panel. Daftarnya akan muncul otomatis di sini."
            aksiHref="/divisi"
            aksiLabel="Jelajahi divisi →"
            jenis="ekskul"
          />
        )}

        {ekskul.length > 0 ? (
          <div className={styles.entriTautan}>
            <Link className={styles.entriTautanItem} href="/event">
              Lihat agenda event <span aria-hidden="true">→</span>
            </Link>
            <Link className={styles.entriTautanItem} href="/divisi">
              Jelajahi divisi <span aria-hidden="true">→</span>
            </Link>
          </div>
        ) : null}
      </section>
    </>
  );
}
