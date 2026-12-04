/**
 * Segmentasi latar BiRefNet-lite di browser.
 * Hanya dimuat saat admin menekan tombol, agar bundel panel tidak membawa runtime ML.
 */

export type TahapHapusLatar = "menyiapkan" | "mengunduh" | "memprediksi" | "menyelesaikan";

export type KemajuanHapusLatar = {
  tahap: TahapHapusLatar;
  persen: number;
  pesan: string;
};

export type HasilHapusLatar = {
  blob: Blob;
  lebar: number;
  tinggi: number;
};

const SISI = 1024;
const MODEL_WASM = "https://huggingface.co/onnx-community/BiRefNet_lite/resolve/main/onnx/model.onnx";
const MODEL_GPU = "https://huggingface.co/onnx-community/BiRefNet_lite/resolve/main/onnx/model_fp16.onnx";
const ORT_CDN = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";
const CACHE_MODEL = "persama-hapus-latar-v1";
const BATAS_SISI = 4096;
const RATA = [0.485, 0.456, 0.406];
const SIMPANGAN = [0.229, 0.224, 0.225];

type ModulOrt = typeof import("onnxruntime-web");
type SesiOrt = Awaited<ReturnType<ModulOrt["InferenceSession"]["create"]>>;

let sesiSiap: Promise<{ ort: ModulOrt; sesi: SesiOrt }> | null = null;

function kanvas(lebar: number, tinggi: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(lebar, tinggi);
  const elemen = document.createElement("canvas");
  elemen.width = lebar;
  elemen.height = tinggi;
  return elemen;
}

function konteks2d(target: HTMLCanvasElement | OffscreenCanvas) {
  const konteks = target.getContext("2d", { willReadFrequently: true });
  if (!konteks) throw new Error("Kanvas 2D tidak tersedia di peramban ini.");
  return konteks;
}

async function simpanKeCache(url: string, muatan: ArrayBuffer) {
  if (!("caches" in globalThis)) return;
  try {
    const cache = await caches.open(CACHE_MODEL);
    await cache.put(url, new Response(muatan));
  } catch {
    // Cache API bisa ditolak mode privat; unduhan tetap berhasil.
  }
}

async function unduhModel(url: string, lapor: (persen: number) => void): Promise<ArrayBuffer> {
  if ("caches" in globalThis) {
    try {
      const cache = await caches.open(CACHE_MODEL);
      const tersimpan = await cache.match(url);
      if (tersimpan) {
        lapor(1);
        return tersimpan.arrayBuffer();
      }
    } catch {
      // Lanjut ke unduhan jaringan.
    }
  }

  const respons = await fetch(url);
  if (!respons.ok) throw new Error(`Gagal mengunduh model (${respons.status}).`);

  const total = Number(respons.headers.get("content-length") ?? 0);
  if (!respons.body || !total) {
    const utuh = await respons.arrayBuffer();
    lapor(1);
    await simpanKeCache(url, utuh);
    return utuh;
  }

  const pembaca = respons.body.getReader();
  const potongan: Uint8Array[] = [];
  let diterima = 0;
  for (;;) {
    const { done, value } = await pembaca.read();
    if (done) break;
    potongan.push(value);
    diterima += value.length;
    lapor(Math.min(1, diterima / total));
  }

  const hasil = new Uint8Array(diterima);
  let posisi = 0;
  for (const bagian of potongan) {
    hasil.set(bagian, posisi);
    posisi += bagian.length;
  }
  await simpanKeCache(url, hasil.buffer.slice(0));
  return hasil.buffer;
}

function aturLingkungan(ort: ModulOrt) {
  // Wajib menunjuk berkas jsep: bundel WebGPU membutuhkan simbol EP WebGPU
  // yang tidak ada di ort-wasm-simd-threaded biasa.
  ort.env.wasm.wasmPaths = ORT_CDN;
  ort.env.wasm.proxy = false;
  const isolasi = typeof globalThis.crossOriginIsolated === "boolean" && globalThis.crossOriginIsolated;
  ort.env.wasm.numThreads = isolasi ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
}

function dukungWebGpu() {
  return typeof navigator !== "undefined" && "gpu" in navigator && Boolean(navigator.gpu);
}

async function siapkanSesi(lapor: (k: KemajuanHapusLatar) => void) {
  if (sesiSiap) return sesiSiap;

  sesiSiap = (async () => {
    const pakaiGpu = dukungWebGpu();
    // Dimuat langsung dari CDN, bukan dibundel: berkas glue WASM milik ORT harus
    // satu folder dengan bundelnya. Saat dibundel Next, glue yang dipilih tidak
    // cocok sehingga EP WebGPU/WASM gagal ("... is not a function").
    const alamatModul = `${ORT_CDN}${pakaiGpu ? "ort.webgpu.bundle.min.mjs" : "ort.wasm.bundle.min.mjs"}`;
    const ort = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ alamatModul)) as ModulOrt;
    aturLingkungan(ort);

    const urlModel = pakaiGpu ? MODEL_GPU : MODEL_WASM;
    const berkas = await unduhModel(urlModel, (persen) =>
      lapor({
        tahap: "mengunduh",
        persen,
        pesan: `Mengunduh model ${pakaiGpu ? "WebGPU" : "WASM"} ${Math.round(persen * 100)}%`,
      }),
    );

    if (pakaiGpu) {
      try {
        const sesi = await ort.InferenceSession.create(new Uint8Array(berkas), {
          executionProviders: ["webgpu"],
          graphOptimizationLevel: "all",
        });
        return { ort, sesi };
      } catch (galatGpu) {
        // GPU ditolak driver: pakai jalur CPU/WASM yang sama di bawah.
        console.warn("[hapus-latar] WebGPU gagal, beralih ke WASM:", galatGpu);
      }
    }

    const cadangan = pakaiGpu ? await unduhModel(MODEL_WASM, (persen) =>
      lapor({
        tahap: "mengunduh",
        persen,
        pesan: `Mengunduh model cadangan ${Math.round(persen * 100)}%`,
      }),
    ) : berkas;

    const sesi = await ort.InferenceSession.create(new Uint8Array(cadangan), {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    }).catch((galatWasm) => {
      console.error("[hapus-latar] gagal membuat sesi WASM:", galatWasm);
      throw new Error(
        "Mesin segmentasi gagal dimuat di peramban ini. Coba peramban terbaru dengan WebGPU (Chrome/Edge 113+), atau aktifkan jalur server HAPUS_LATAR_SERVER_URL.",
      );
    });
    return { ort, sesi };
  })().catch((galat) => {
    sesiSiap = null;
    throw galat;
  });

  return sesiSiap;
}

function keTensor(ort: ModulOrt, bitmap: ImageBitmap) {
  const papan = kanvas(SISI, SISI);
  konteks2d(papan).drawImage(bitmap, 0, 0, SISI, SISI);
  const { data } = konteks2d(papan).getImageData(0, 0, SISI, SISI);
  const jumlah = SISI * SISI;
  const masukan = new Float32Array(3 * jumlah);
  for (let i = 0; i < jumlah; i++) {
    const dasar = i * 4;
    masukan[i] = (data[dasar] / 255 - RATA[0]) / SIMPANGAN[0];
    masukan[jumlah + i] = (data[dasar + 1] / 255 - RATA[1]) / SIMPANGAN[1];
    masukan[2 * jumlah + i] = (data[dasar + 2] / 255 - RATA[2]) / SIMPANGAN[2];
  }
  return new ort.Tensor("float32", masukan, [1, 3, SISI, SISI]);
}

/** Dekode biner fp16 menjadi f32, dipakai keluaran model presisi setengah. */
function dariSetengah(biner: Uint16Array) {
  const hasil = new Float32Array(biner.length);
  for (let i = 0; i < biner.length; i++) {
    const x = biner[i];
    const tanda = x & 0x8000 ? -1 : 1;
    const eksponen = (x >> 10) & 0x1f;
    const mantisa = x & 0x3ff;
    if (eksponen === 0) hasil[i] = tanda * mantisa * 2 ** -24;
    else if (eksponen === 31) hasil[i] = mantisa ? Number.NaN : tanda * Number.POSITIVE_INFINITY;
    else hasil[i] = tanda * (1 + mantisa / 1024) * 2 ** (eksponen - 15);
  }
  return hasil;
}

function keSkorAlpha(keluaran: { data: Float32Array | Uint8Array | Uint16Array }) {
  const data = keluaran.data;
  const skor = data instanceof Uint16Array ? dariSetengah(data) : Float32Array.from(data as ArrayLike<number>);
  let min = Number.POSITIVE_INFINITY;
  let maks = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < skor.length; i++) {
    // Logit BiRefNet: sigmoid lalu normalisasi menstabilkan skala keluaran.
    const nilai = 1 / (1 + Math.exp(-skor[i]));
    skor[i] = nilai;
    if (nilai < min) min = nilai;
    if (nilai > maks) maks = nilai;
  }
  const rentang = maks - min;
  if (rentang > 0.0001) {
    for (let i = 0; i < skor.length; i++) skor[i] = (skor[i] - min) / rentang;
  }
  return skor;
}

async function keBlob(target: HTMLCanvasElement | OffscreenCanvas) {
  if ("convertToBlob" in target) return target.convertToBlob({ type: "image/png" });
  return new Promise<Blob>((selesai, gagal) => {
    target.toBlob((blob) => (blob ? selesai(blob) : gagal(new Error("Gagal membuat PNG."))), "image/png");
  });
}

export async function hapusLatar(berkas: Blob, lapor: (k: KemajuanHapusLatar) => void): Promise<HasilHapusLatar> {
  lapor({ tahap: "menyiapkan", persen: 0, pesan: "Menyiapkan mesin segmentasi…" });
  const { ort, sesi } = await siapkanSesi(lapor);

  const bitmap = await createImageBitmap(berkas, { imageOrientation: "from-image" });
  try {
    const lebar = Math.min(bitmap.width, BATAS_SISI);
    const tinggi = Math.round((bitmap.height / bitmap.width) * lebar);

    lapor({ tahap: "memprediksi", persen: 0, pesan: "Menghitung topeng latar…" });
    const masukan = keTensor(ort, bitmap);
    const keluaran = await sesi.run({ [sesi.inputNames[0]]: masukan }).catch((galatJalan) => {
      console.error("[hapus-latar] inferensi gagal:", galatJalan);
      throw new Error(
        "Inferensi gagal di peramban ini (memori GPU/WASM tidak cukup). Coba gambar lebih kecil atau peramban lain.",
      );
    });

    lapor({ tahap: "menyelesaikan", persen: 0.7, pesan: "Memperhalus tepi…" });
    const alpha = keSkorAlpha(keluaran[sesi.outputNames[0]] as { data: Float32Array | Uint8Array | Uint16Array });

    const papanMask = kanvas(SISI, SISI);
    const konteksMask = konteks2d(papanMask);
    const gambarMask = konteksMask.createImageData(SISI, SISI);
    for (let i = 0; i < alpha.length; i++) {
      const dasar = i * 4;
      gambarMask.data[dasar] = 255;
      gambarMask.data[dasar + 1] = 255;
      gambarMask.data[dasar + 2] = 255;
      gambarMask.data[dasar + 3] = Math.round(Math.min(1, Math.max(0, alpha[i])) * 255);
    }
    konteksMask.putImageData(gambarMask, 0, 0);

    const papanHasil = kanvas(lebar, tinggi);
    const konteksHasil = konteks2d(papanHasil);
    konteksHasil.imageSmoothingEnabled = true;
    konteksHasil.imageSmoothingQuality = "high";
    konteksHasil.drawImage(bitmap, 0, 0, lebar, tinggi);

    const papanAlpha = kanvas(lebar, tinggi);
    const konteksAlpha = konteks2d(papanAlpha);
    konteksAlpha.imageSmoothingEnabled = true;
    konteksAlpha.imageSmoothingQuality = "high";
    konteksAlpha.drawImage(papanMask, 0, 0, SISI, SISI, 0, 0, lebar, tinggi);

    konteksHasil.globalCompositeOperation = "destination-in";
    konteksHasil.drawImage(papanAlpha, 0, 0);

    lapor({ tahap: "menyelesaikan", persen: 1, pesan: "Menyiapkan PNG transparan…" });
    const blob = await keBlob(papanHasil);
    return { blob, lebar, tinggi };
  } finally {
    bitmap.close();
  }
}
