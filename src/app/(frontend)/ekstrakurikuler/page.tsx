import type { Metadata } from "next";
import Link from "next/link";

import { KartuEkskul } from "@/components/site/cards";
import { KeadaanKosong } from "@/components/site/ui";
import styles from "@/components/site/site.module.css";
import { ambilEkstrakurikuler } from "@/lib/content";

export const metadata: Metadata = {
  title: "Ekstrakurikuler",
  description:
    "Daftar ekstrakurikuler di SMK-SMAK Makassar yang dikelola PERSAMA. Daftar kegiatan saja, tanpa pendaftaran.",
};

export default async function EkstrakurikulerPage() {
  const ekskul = await ambilEkstrakurikuler();

  return (
    <>
      <p className={styles.eyebrow}>Minat</p>
      <h1 className={styles.title} style={{ maxWidth: "18ch" }}>
        Ekstrakurikuler
      </h1>
      <p className={styles.lead} style={{ marginTop: "var(--sp-16)" }}>
        Kegiatan pengembangan minat di luar jam pelajaran. Halaman ini hanya
        menampilkan daftar kegiatan; pendaftaran tidak dilakukan lewat situs.
      </p>

      <div className={styles.section}>
        <div className={styles.ekskulLayout}>
          {ekskul.length > 0 ? (
            <section className={styles.ekskulIndeks} aria-labelledby="ekskul-daftar">
              <div className={styles.ekskulIndeksKepala}>
                <h2 className={styles.ekskulIndeksJudul} id="ekskul-daftar">
                  Daftar kegiatan
                </h2>
                <p className={styles.ekskulIndeksJumlah}>
                  {ekskul.length} ekstrakurikuler
                </p>
              </div>
              {ekskul.map((item) => (
                <KartuEkskul key={item.id} ekskul={item} />
              ))}
            </section>
          ) : (
            <section aria-label="Daftar ekstrakurikuler">
              <KeadaanKosong
                judul="Data ekstrakurikuler belum diisi"
                teks="Admin dapat menambahkan ekstrakurikuler lewat panel. Daftarnya akan muncul otomatis di sini."
                aksiHref="/divisi"
                aksiLabel="Jelajahi divisi →"
                jenis="ekskul"
              />
            </section>
          )}

          <aside className={styles.ekskulPanel} aria-labelledby="ekskul-jelajah">
            <h2 className={styles.ekskulPanelJudul} id="ekskul-jelajah">
              Ingin tahu kegiatan lain?
            </h2>
            <p className={styles.ekskulPanelTeks}>
              Lihat agenda event PERSAMA atau jelajahi divisi yang menjalankan
              program kerja.
            </p>
            <div className={styles.ekskulPanelAksi}>
              <Link className={`${styles.button} ${styles.buttonPrimary}`} href="/event">
                Lihat event
              </Link>
              <Link className={`${styles.button} ${styles.buttonSecondary}`} href="/divisi">
                Lihat divisi
              </Link>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
