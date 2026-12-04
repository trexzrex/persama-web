import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { InferenceSession, Tensor } from "onnxruntime-node";
import sharp from "sharp";

/**
 * Segmentasi latar MODNet di server (Node).
 * Dipakai sebagai jalur utama panel admin: peramban tidak perlu mengunduh model.
 * Bila gagal, panel otomatis kembali ke model MODNet di peramban.
 *
 * Skala 576 dipilih setelah uji beberapa skala: 512 menyisakan potongan latar
 * di sisi tubuh, sedangkan 768-1024 justru menggerus tepi lengan. 576 bersih
 * di keduanya dan tetap cepat.
 *
 * Masker lalu dirapikan:
 * - median 5x5 membuang bintik latar di dalam subjek,
 * - peregangan kontras alpha menghapus sisa latar samar di tepi,
 * - erosi 1 px memotong garis latar tipis yang masih menempel.
 */

const MODEL_URL = "https://huggingface.co/Xenova/modnet/resolve/main/onnx/model.onnx";
const MODEL_FILE = path.join(tmpdir(), "persama-modnet-1.22.onnx");
const SKALA = 576;
const BATAS_SISI = 4096;
const ALPHA_BAWAH = 8;
const ALPHA_ATAS = 247;
const RATA = 0.5;
const SIMPANGAN = 0.5;

let sesiSiap: Promise<InferenceSession> | null = null;

async function ambilModel(): Promise<Buffer> {
  try {
    const tersimpan = await readFile(MODEL_FILE);
    if (tersimpan.length > 1_000_000) return tersimpan;
  } catch {
    // Belum ada di disk sementara.
  }

  const respons = await fetch(MODEL_URL);
  if (!respons.ok) throw new Error(`Gagal mengunduh model (${respons.status}).`);
  const berkas = Buffer.from(await respons.arrayBuffer());
  try {
    await mkdir(path.dirname(MODEL_FILE), { recursive: true });
    await writeFile(MODEL_FILE, berkas);
  } catch {
    // Disk sementara bisa ditolak; tetap pakai berkas di memori.
  }
  return berkas;
}

/**
 * Sesi CPU dengan dua utas: cukup cepat untuk satu gambar dan tetap jauh
 * di bawah batas memori fungsi server.
 */
function siapkanSesi() {
  sesiSiap ??= (async () => {
    const berkas = await ambilModel();
    return InferenceSession.create(berkas, {
      executionProviders: ["cpu"],
      graphOptimizationLevel: "all",
      intraOpNumThreads: 2,
    });
  })().catch((galat) => {
    sesiSiap = null;
    throw galat;
  });
  return sesiSiap;
}

/** Median 5x5: menghapus bintik dan lubang kecil pada masker. */
function median5(sumber: Uint8Array, lebar: number, tinggi: number): Uint8Array {
  const hasil = new Uint8Array(lebar * tinggi);
  const jendela = new Uint8Array(25);
  for (let y = 0; y < tinggi; y++) {
    for (let x = 0; x < lebar; x++) {
      let k = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const yy = Math.min(tinggi - 1, Math.max(0, y + dy));
        for (let dx = -2; dx <= 2; dx++) {
          const xx = Math.min(lebar - 1, Math.max(0, x + dx));
          jendela[k++] = sumber[yy * lebar + xx];
        }
      }
      // Urutkan 25 nilai dengan insertion sort (lebih cepat daripada Array#sort).
      for (let a = 1; a < 25; a++) {
        const nilai = jendela[a];
        let b = a - 1;
        while (b >= 0 && jendela[b] > nilai) {
          jendela[b + 1] = jendela[b];
          b--;
        }
        jendela[b + 1] = nilai;
      }
      hasil[y * lebar + x] = jendela[12];
    }
  }
  return hasil;
}

/** Regangkan alpha agar sisa latar samar menjadi benar-benar transparan. */
function regangkanAlpha(sumber: Uint8Array): Uint8Array {
  const hasil = new Uint8Array(sumber.length);
  const skala = 255 / (ALPHA_ATAS - ALPHA_BAWAH);
  for (let i = 0; i < sumber.length; i++) {
    const nilai = (sumber[i] - ALPHA_BAWAH) * skala;
    hasil[i] = nilai <= 0 ? 0 : nilai >= 255 ? 255 : nilai;
  }
  return hasil;
}

/** Erosi 3x3: memotong tepi tipis yang masih membawa warna latar. */
function erosi3(sumber: Uint8Array, lebar: number, tinggi: number): Uint8Array {
  const hasil = new Uint8Array(lebar * tinggi);
  for (let y = 0; y < tinggi; y++) {
    for (let x = 0; x < lebar; x++) {
      let minimum = 255;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.min(tinggi - 1, Math.max(0, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const nilai = sumber[yy * lebar + Math.min(lebar - 1, Math.max(0, x + dx))];
          if (nilai < minimum) minimum = nilai;
        }
      }
      hasil[y * lebar + x] = minimum;
    }
  }
  return hasil;
}

async function hitungMask(
  sesi: InferenceSession,
  gambar: Buffer,
): Promise<{ data: Uint8Array; lebar: number; tinggi: number }> {
  const meta = await sharp(gambar).metadata();
  const lebarGambar = meta.width ?? 1;
  const tinggiGambar = meta.height ?? 1;

  const skala = SKALA / Math.min(lebarGambar, tinggiGambar);
  const lebar = Math.max(32, Math.round((lebarGambar * skala) / 32) * 32);
  const tinggi = Math.max(32, Math.round((tinggiGambar * skala) / 32) * 32);

  const { data: rgb } = await sharp(gambar)
    .resize(lebar, tinggi, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const jumlah = lebar * tinggi;
  const masukan = new Float32Array(3 * jumlah);
  for (let i = 0; i < jumlah; i++) {
    const dasar = i * 3;
    masukan[i] = (rgb[dasar] / 255 - RATA) / SIMPANGAN;
    masukan[jumlah + i] = (rgb[dasar + 1] / 255 - RATA) / SIMPANGAN;
    masukan[2 * jumlah + i] = (rgb[dasar + 2] / 255 - RATA) / SIMPANGAN;
  }

  const keluaran = await sesi.run({
    [sesi.inputNames[0]]: new Tensor("float32", masukan, [1, 3, tinggi, lebar]),
  });
  const tensor = keluaran[sesi.outputNames[0]];
  const mentah = new Uint8Array(jumlah);
  for (let i = 0; i < jumlah; i++) {
    const nilai = Math.round((tensor.data as Float32Array)[i] * 255);
    mentah[i] = nilai <= 0 ? 0 : nilai >= 255 ? 255 : nilai;
  }

  const rapi = erosi3(regangkanAlpha(median5(mentah, lebar, tinggi)), lebar, tinggi);
  return { data: rapi, lebar, tinggi };
}

export type HasilServer = {
  png: Buffer;
  lebar: number;
  tinggi: number;
};

export async function hapusLatarServer(masukan: Buffer): Promise<HasilServer> {
  const batas = await sharp(masukan)
    .rotate()
    .resize({ width: BATAS_SISI, height: BATAS_SISI, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });

  const lebar = batas.info.width;
  const tinggi = batas.info.height;

  const sesi = await siapkanSesi();
  const mask = await hitungMask(sesi, batas.data);

  const diperbesar = await sharp(Buffer.from(mask.data), {
    raw: { width: mask.lebar, height: mask.tinggi, channels: 1 },
  })
    .resize(lebar, tinggi, { fit: "fill", kernel: "lanczos3" })
    .raw()
    .toBuffer();

  const langkah = diperbesar.length / (lebar * tinggi);
  const { data: dasarRgb } = await sharp(batas.data)
    .resize(lebar, tinggi, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const rgba = Buffer.allocUnsafe(lebar * tinggi * 4);
  for (let i = 0; i < lebar * tinggi; i++) {
    rgba[i * 4] = dasarRgb[i * 3];
    rgba[i * 4 + 1] = dasarRgb[i * 3 + 1];
    rgba[i * 4 + 2] = dasarRgb[i * 3 + 2];
    rgba[i * 4 + 3] = diperbesar[Math.floor(i * langkah)];
  }

  const png = await sharp(rgba, { raw: { width: lebar, height: tinggi, channels: 4 } })
    .png({ compressionLevel: 6 })
    .toBuffer();

  return { png, lebar, tinggi };
}
