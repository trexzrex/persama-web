import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { InferenceSession, Tensor } from "onnxruntime-node";
import sharp from "sharp";

/**
 * Segmentasi latar MODNet di server (Node).
 * Dipakai sebagai jalur utama panel admin: peramban tidak perlu mengunduh model.
 * Bila gagal, panel otomatis kembali ke model di peramban.
 */

const MODEL_URL = "https://huggingface.co/Xenova/modnet/resolve/main/onnx/model.onnx";
const MODEL_FILE = path.join(tmpdir(), "persama-modnet-1.22.onnx");
const SISI_PENDEK = 512;
const BATAS_SISI = 4096;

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

function siapkanSesi() {
  sesiSiap ??= (async () => {
    const berkas = await ambilModel();
    const sesi = await InferenceSession.create(berkas, {
      executionProviders: ["cpu"],
      graphOptimizationLevel: "all",
      intraOpNumThreads: 2,
    });
    return sesi;
  })().catch((galat) => {
    sesiSiap = null;
    throw galat;
  });
  return sesiSiap;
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

  const { data: gambarBatas, info } = batas;
  const lebar = info.width;
  const tinggi = info.height;

  const skala = SISI_PENDEK / Math.min(lebar, tinggi);
  const lebarMask = Math.max(32, Math.round((lebar * skala) / 32) * 32);
  const tinggiMask = Math.max(32, Math.round((tinggi * skala) / 32) * 32);

  const { data: rgb } = await sharp(gambarBatas)
    .resize(lebarMask, tinggiMask, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const jumlah = lebarMask * tinggiMask;
  const masukanModel = new Float32Array(3 * jumlah);
  for (let i = 0; i < jumlah; i++) {
    const dasar = i * 3;
    masukanModel[i] = (rgb[dasar] / 255 - 0.5) / 0.5;
    masukanModel[jumlah + i] = (rgb[dasar + 1] / 255 - 0.5) / 0.5;
    masukanModel[2 * jumlah + i] = (rgb[dasar + 2] / 255 - 0.5) / 0.5;
  }

  const sesi = await siapkanSesi();
  const keluaran = await sesi.run({
    [sesi.inputNames[0]]: new Tensor("float32", masukanModel, [1, 3, tinggiMask, lebarMask]),
  });

  const tensor = keluaran[sesi.outputNames[0]];
  const dataAlpha = tensor.data as Float32Array;
  const alphaKecil = Buffer.allocUnsafe(jumlah);
  for (let i = 0; i < jumlah; i++) {
    alphaKecil[i] = Math.max(0, Math.min(255, Math.round(dataAlpha[i] * 255)));
  }

  // Sharp memperlakukan masukan 1 kanal sebagai 3 kanal grayscale;
  // ambil kanal pertama lalu susun RGBA utuh secara manual.
  const alphaBesar = await sharp(alphaKecil, {
    raw: { width: lebarMask, height: tinggiMask, channels: 1 },
  })
    .resize(lebar, tinggi, { fit: "fill", kernel: "lanczos3" })
    .raw()
    .toBuffer();

  const { data: dasarRgb } = await sharp(gambarBatas)
    .resize(lebar, tinggi, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const langkahAlpha = alphaBesar.length / (lebar * tinggi);
  const rgba = Buffer.allocUnsafe(lebar * tinggi * 4);
  for (let i = 0; i < lebar * tinggi; i++) {
    rgba[i * 4] = dasarRgb[i * 3];
    rgba[i * 4 + 1] = dasarRgb[i * 3 + 1];
    rgba[i * 4 + 2] = dasarRgb[i * 3 + 2];
    rgba[i * 4 + 3] = alphaBesar[Math.floor(i * langkahAlpha)];
  }

  const png = await sharp(rgba, { raw: { width: lebar, height: tinggi, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer();

  return { png, lebar, tinggi };
}
