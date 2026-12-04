"use client";

import { useDocumentInfo } from "@payloadcms/ui";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  hapusLatar,
  type HasilHapusLatar,
  type KemajuanHapusLatar,
  type TahapHapusLatar,
} from "./hapus-latar/model";

type StatusPanel = "diam" | "menyiapkan" | "memproses" | "selesai" | "galat" | "menyimpan";

type DataMedia = {
  url?: string | null;
  teksAlternatif?: string | null;
  kredit?: string | null;
  mimeType?: string | null;
  filename?: string | null;
};

const LABEL_TAHAP: Record<TahapHapusLatar, string> = {
  menyiapkan: "Menyiapkan mesin",
  mengunduh: "Mengunduh model",
  memprediksi: "Menghitung topeng",
  menyelesaikan: "Merapikan tepi",
};

function namaBerkas(asli: string | null | undefined) {
  const dasar = (asli ?? "gambar").replace(/\.[^.]+$/, "");
  return `${dasar}-tanpa-latar.png`;
}

/** Kecilkan gambar sebelum dikirim agar di bawah batas unggah server. */
async function siapkanUnggahan(berkas: Blob): Promise<File> {
  const bitmap = await createImageBitmap(berkas, { imageOrientation: "from-image" });
  try {
    const sisi = Math.max(bitmap.width, bitmap.height);
    const faktor = sisi > 2560 ? 2560 / sisi : 1;
    const lebar = Math.max(1, Math.round(bitmap.width * faktor));
    const tinggi = Math.max(1, Math.round(bitmap.height * faktor));

    const papan = document.createElement("canvas");
    papan.width = lebar;
    papan.height = tinggi;
    const konteks = papan.getContext("2d");
    if (!konteks) throw new Error("Kanvas 2D tidak tersedia.");
    konteks.imageSmoothingEnabled = true;
    konteks.imageSmoothingQuality = "high";
    konteks.drawImage(bitmap, 0, 0, lebar, tinggi);

    const gambar = await new Promise<Blob | null>((selesai) => papan.toBlob(selesai, "image/jpeg", 0.92));
    if (!gambar) throw new Error("Gagal menyiapkan gambar.");
    return new File([gambar], "gambar.jpg", { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}

export default function HapusLatar() {
  const { id, data } = useDocumentInfo();
  const media = (data ?? {}) as DataMedia;

  const [status, setStatus] = useState<StatusPanel>("diam");
  const [kemajuan, setKemajuan] = useState<KemajuanHapusLatar | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [hasil, setHasil] = useState<HasilHapusLatar | null>(null);
  const [pratinjau, setPratinjau] = useState<string | null>(null);
  const [tersimpan, setTersimpan] = useState<{ id: string | number; judul: string } | null>(null);

  const urlPratinjau = useRef<string | null>(null);

  useEffect(
    () => () => {
      if (urlPratinjau.current) URL.revokeObjectURL(urlPratinjau.current);
    },
    [],
  );

  const gantiPratinjau = useCallback((hasilBaru: HasilHapusLatar | null) => {
    if (urlPratinjau.current) URL.revokeObjectURL(urlPratinjau.current);
    urlPratinjau.current = hasilBaru ? URL.createObjectURL(hasilBaru.blob) : null;
    setPratinjau(urlPratinjau.current);
  }, []);

  const gambar = typeof media.mimeType === "string" ? media.mimeType.startsWith("image/") : Boolean(media.url);

  async function proses() {
    if (!id || !gambar) return;
    setGalat(null);
    setTersimpan(null);
    setHasil(null);
    gantiPratinjau(null);
    setStatus("menyiapkan");
    setKemajuan({ tahap: "menyiapkan", persen: 0, pesan: "Menyiapkan mesin segmentasi…" });

    try {
      const sumber = await fetch(`/api/hapus-latar/sumber?id=${encodeURIComponent(String(id))}`, {
        credentials: "include",
      });
      if (!sumber.ok) throw new Error("Gambar sumber tidak dapat dibaca. Simpan media lalu muat ulang halaman.");

      const berkas = await sumber.blob();

      let keluaran: HasilHapusLatar | null = null;
      try {
        setKemajuan({ tahap: "menyiapkan", persen: 0.1, pesan: "Mengirim gambar ke server…" });
        const kiriman = await siapkanUnggahan(berkas);
        const badan = new FormData();
        badan.append("file", kiriman);
        const balasan = await fetch("/api/hapus-latar", {
          method: "POST",
          body: badan,
          credentials: "include",
          signal: AbortSignal.timeout(110_000),
        });
        const tipe = balasan.headers.get("content-type") ?? "";
        if (balasan.ok && tipe.startsWith("image/")) {
          const blob = await balasan.blob();
          const lebar = Number(balasan.headers.get("x-hasil-lebar") ?? 0) || undefined;
          const tinggi = Number(balasan.headers.get("x-hasil-tinggi") ?? 0) || undefined;
          if (lebar && tinggi) {
            keluaran = { blob, lebar, tinggi };
          } else {
            const bitmap = await createImageBitmap(blob);
            keluaran = { blob, lebar: bitmap.width, tinggi: bitmap.height };
            bitmap.close();
          }
        }
      } catch {
        // Server tidak tersedia: lanjut memakai model di peramban.
      }

      keluaran ??= await hapusLatar(berkas, setKemajuan);
      setHasil(keluaran);
      gantiPratinjau(keluaran);
      setStatus("selesai");
      setKemajuan({ tahap: "menyelesaikan", persen: 1, pesan: "Latar dihapus. Periksa hasil di bawah." });
    } catch (kesalahan) {
      setStatus("galat");
      setGalat(kesalahan instanceof Error ? kesalahan.message : "Gagal menghapus latar.");
    }
  }

  async function simpanSebagaiMediaBaru() {
    if (!hasil) return;
    setStatus("menyimpan");
    setGalat(null);
    try {
      const badan = new FormData();
      badan.append("file", new File([hasil.blob], namaBerkas(media.filename), { type: "image/png" }));
      const teks = media.teksAlternatif?.trim();
      badan.append("teksAlternatif", teks ? `${teks} (tanpa latar)` : "Gambar tanpa latar");
      if (media.kredit?.trim()) badan.append("kredit", media.kredit);

      const respons = await fetch("/api/media", {
        method: "POST",
        body: badan,
        credentials: "include",
      });
      const isi = (await respons.json().catch(() => null)) as { doc?: { id?: string | number } } | null;
      if (!respons.ok || !isi?.doc?.id) {
        throw new Error("Media baru tidak tersimpan. Periksa izin unggah akun ini.");
      }
      setTersimpan({ id: isi.doc.id, judul: namaBerkas(media.filename) });
      setStatus("selesai");
    } catch (kesalahan) {
      setStatus("galat");
      setGalat(kesalahan instanceof Error ? kesalahan.message : "Gagal menyimpan media baru.");
    }
  }

  const sibuk = status === "menyiapkan" || status === "memproses" || status === "menyimpan";
  const persen = Math.round((kemajuan?.persen ?? 0) * 100);

  return (
    <section className="persama-hapus-latar" aria-labelledby="persama-hapus-latar-judul">
      <div className="persama-hapus-latar__kepala">
        <div>
          <h3 id="persama-hapus-latar-judul">Hapus latar otomatis</h3>
          <p>
            Segmentasi diproses di server PERSAMA. Bila server tidak siap, panel otomatis memakai model MODNet
            (khusus potret) di peramban ini; model diunduh sekali lalu disimpan di cache peramban.
          </p>
        </div>
        <button
          type="button"
          className="persama-hapus-latar__tombol"
          onClick={proses}
          disabled={!id || !gambar || sibuk}
        >
          {status === "menyiapkan" || status === "memproses" ? "Memproses…" : "Hapus latar"}
        </button>
      </div>

      {!id && <p role="status">Simpan media ini dulu sebelum menghapus latar.</p>}
      {id && !gambar && <p role="status">Hapus latar hanya tersedia untuk berkas gambar.</p>}

      {sibuk && (
        <div className="persama-hapus-latar__kemajuan">
          <label htmlFor="persama-hapus-latar-progress">
            {kemajuan ? `${LABEL_TAHAP[kemajuan.tahap]} (${persen}%)` : "Menyiapkan…"}
          </label>
          <progress id="persama-hapus-latar-progress" max={100} value={persen} />
          <p aria-live="polite" className="persama-hapus-latar__status">
            {kemajuan?.pesan ?? "Menyiapkan…"}
          </p>
        </div>
      )}

      {galat && (
        <p role="alert" className="persama-hapus-latar__galat">
          {galat}
        </p>
      )}

      {(media.url || pratinjau) && (
        <div className="persama-hapus-latar__gulir">
          <div className="persama-hapus-latar__bandingkan">
            <figure>
              <figcaption>Asli</figcaption>
              {media.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={media.url} alt={media.teksAlternatif ?? "Gambar asli"} className="persama-hapus-latar__gambar" />
              ) : (
                <div className="persama-hapus-latar__kotak" />
              )}
            </figure>
            <figure>
              <figcaption>Tanpa latar</figcaption>
              {pratinjau ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={pratinjau} alt="Hasil tanpa latar" className="persama-hapus-latar__gambar" />
              ) : (
                <div className="persama-hapus-latar__kotak" aria-hidden="true" />
              )}
            </figure>
          </div>
        </div>
      )}

      {hasil && (
        <div className="persama-hapus-latar__aksi">
          <button type="button" className="persama-hapus-latar__tombol" onClick={simpanSebagaiMediaBaru} disabled={sibuk}>
            Simpan sebagai media baru
          </button>
          {pratinjau && (
            <a className="persama-hapus-latar__tautan" href={pratinjau} download={namaBerkas(media.filename)}>
              Unduh PNG
            </a>
          )}
          <span className="persama-hapus-latar__meta">
            {hasil.lebar} × {hasil.tinggi} px · PNG transparan
          </span>
        </div>
      )}

      {tersimpan && (
        <p role="status" className="persama-hapus-latar__sukses">
          Tersimpan: <a href={`/admin/collections/media/${tersimpan.id}`}>{tersimpan.judul}</a>
        </p>
      )}
    </section>
  );
}
