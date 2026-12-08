import type { ReactNode } from "react";
import Link from "next/link";
import { alamatMedia, teksAltMedia } from "@/lib/content";
import { formatRentangTanggal, statusEvent } from "@/lib/format";
import type { Divisi, EventItem, MediaRel, Pengurus } from "@/lib/types";
import { Gambar } from "./ui";
import styles from "./halaman-publik.module.css";

export function HalamanPublik({ jenis, children }: {
  jenis: "divisi" | "event" | "tabloid" | "tentang";
  children: ReactNode;
}) {
  return <div className={`${styles.halaman} ${styles[jenis]}`}>{children}</div>;
}

export function PembukaHalaman({ judul, children, keterangan }: {
  judul: string;
  children?: ReactNode;
  keterangan?: string;
}) {
  return (
    <header className={styles.pembuka}>
      <h1>{judul}</h1>
      {children ? <div className={styles.pengantar}>{children}</div> : null}
      {keterangan ? <p className={styles.keterangan}>{keterangan}</p> : null}
    </header>
  );
}

function KartuKelompok({ nama, foto, deskripsi, data, href, labelTautan }: {
  nama: string;
  foto?: MediaRel;
  deskripsi?: string | null;
  data: { label: string; nilai: string }[];
  href: string;
  labelTautan: string;
}) {
  return (
    <article className={styles.divisiItem}>
      <Link className={styles.divisiTautan} href={href}>
        <div className={styles.divisiFoto}>
          <Gambar media={foto} alt={teksAltMedia(foto, nama)} className={styles.foto} labelKosong="Foto belum tersedia" />
        </div>
        <div className={styles.divisiIsi}>
          <h2>{nama}</h2>
          {deskripsi?.trim() ? <p className={styles.deskripsi}>{deskripsi}</p> : null}
          <dl className={styles.divisiData}>
            {data.map((item) => (
              <div key={item.label}><dt>{item.label}</dt><dd>{item.nilai}</dd></div>
            ))}
          </dl>
          <span className={styles.tautan}>{labelTautan} <span aria-hidden="true">→</span></span>
        </div>
      </Link>
    </article>
  );
}

export function DivisiPublik({ divisi, koordinator, jumlahAnggota }: {
  divisi: Divisi;
  koordinator?: Pengurus | null;
  jumlahAnggota: number;
}) {
  return (
    <KartuKelompok
      nama={divisi.nama}
      foto={divisi.fotoGrup || koordinator?.foto}
      deskripsi={divisi.deskripsiSingkat}
      data={[
        { label: "Koordinator", nilai: koordinator?.nama || "Belum diisi" },
        { label: "Anggota", nilai: `${jumlahAnggota} orang` },
      ]}
      href={`/divisi/${divisi.slug}`}
      labelTautan="Tentang divisi"
    />
  );
}

export function IntiPublik({ nama, foto, ketua, jumlahAnggota }: {
  nama: string;
  foto?: MediaRel;
  ketua?: Pengurus | null;
  jumlahAnggota: number;
}) {
  return (
    <KartuKelompok
      nama={nama}
      foto={foto || ketua?.foto}
      deskripsi="Pengurus inti yang mengoordinasikan divisi dan program kerja PERSAMA."
      data={[
        { label: "Ketua", nilai: ketua?.nama || "Belum diisi" },
        { label: "Anggota", nilai: `${jumlahAnggota} orang` },
      ]}
      href="/inti-persama"
      labelTautan="Kenali INTI PERSAMA"
    />
  );
}

export function EventPublik({ event }: { event: EventItem }) {
  const status = statusEvent(event);
  return (
    <article className={styles.eventItem}>
      <Link className={styles.eventTautan} href={`/event/${event.slug}`}>
        <div className={styles.eventFoto}>
          <Gambar media={event.poster} alt={teksAltMedia(event.poster, `Poster ${event.judul}`)} className={styles.foto} labelKosong="Dokumentasi belum tersedia" />
        </div>
        <div className={styles.eventIsi}>
          <p className={styles.eventTanggal}>{formatRentangTanggal(event.tanggalMulai, event.tanggalSelesai)}</p>
          <h3>{event.judul}</h3>
          {event.lokasi?.trim() ? <p className={styles.deskripsi}>{event.lokasi}</p> : null}
          <p className={styles.eventStatus}>{status === "selesai" ? "Kegiatan selesai" : status === "berlangsung" ? "Sedang berlangsung" : "Agenda mendatang"}{event.contoh ? " (contoh)" : ""}</p>
          <span className={styles.tautan}>Lihat kegiatan <span aria-hidden="true">→</span></span>
        </div>
      </Link>
    </article>
  );
}

export function PengurusPublik({ orang }: { orang: Pengurus }) {
  const adaFoto = Boolean(alamatMedia(orang.foto));
  return (
    <article className={styles.pengurus}>
      <div className={`${styles.pengurusFoto} ${!adaFoto ? styles.tanpaFoto : ""}`}>
        <Gambar media={orang.foto} alt={teksAltMedia(orang.foto, orang.nama ? `Foto ${orang.nama}` : orang.jabatan)} className={styles.foto} labelKosong="Foto belum tersedia" />
      </div>
      <h3>{orang.nama || "Nama belum diisi"}</h3>
      <p>{orang.jabatan}</p>
    </article>
  );
}
