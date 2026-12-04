/**
 * Segmentasi latar MODNet di browser.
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

const SISI_PENDEK = 512;
const MODEL_URL = "https://huggingface.co/Xenova/modnet/resolve/main/onnx/model.onnx";
const ORT_CDN = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";
const CACHE_MODEL = "persama-hapus-latar-v2";
const BATAS_SISI = 4096;
const RATA = 0.5;
const SIMPANGAN = 0.5;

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

async function unduhModel(url: string, lapor: (k: KemajuanHapusLatar) => void): Promise<ArrayBuffer> {
  if ("caches" in globalThis) {
    try {
      const cache = await caches.open(CACHE_MODEL);
      const tersimpan = await cache.match(url);
      if (tersimpan) {
        lapor({ tahap: "mengunduh", persen: 0.4, pesan: "Model diambil dari cache peramban." });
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
    lapor({ tahap: "mengunduh", persen: 0.4, pesan: "Model selesai diunduh." });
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
    lapor({
      tahap: "mengunduh",
      persen: Math.min(0.4, (diterima / total) * 0.4),
      pesan: `Mengunduh model ${Math.round((diterima / total) * 100)}%`,
    });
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
  // Berkas glue WASM harus satu folder dengan bundelnya, jadi dimuat dari CDN.
  ort.env.wasm.wasmPaths = ORT_CDN;
  ort.env.wasm.proxy = false;
  const isolasi = typeof globalThis.crossOriginIsolated === "boolean" && globalThis.crossOriginIsolated;
  ort.env.wasm.numThreads = isolasi ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
}

async function siapkanSesi(lapor: (k: KemajuanHapusLatar) => void) {
  if (sesiSiap) return sesiSiap;

  sesiSiap = (async () => {
    const alamatModul = `${ORT_CDN}ort.wasm.bundle.min.mjs`;
    const ort = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ alamatModul)) as ModulOrt;
    aturLingkungan(ort);

    const berkas = await unduhModel(MODEL_URL, lapor);
    const sesi = await ort.InferenceSession.create(new Uint8Array(berkas), {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    }).catch((galatWasm) => {
      console.error("[hapus-latar] gagal membuat sesi WASM:", galatWasm);
      throw new Error(
        "Mesin segmentasi gagal dimuat di peramban ini. Coba peramban terbaru atau aktifkan jalur server HAPUS_LATAR_SERVER_URL.",
      );
    });
    return { ort, sesi };
  })().catch((galat) => {
    sesiSiap = null;
    throw galat;
  });

  return sesiSiap;
}

async function keTensor(ort: ModulOrt, bitmap: ImageBitmap) {
  const lebarPendek = SISI_PENDEK;
  const skala = lebarPendek / Math.min(bitmap.width, bitmap.height);
  const lebar = Math.max(32, Math.round((bitmap.width * skala) / 32) * 32);
  const tinggi = Math.max(32, Math.round((bitmap.height * skala) / 32) * 32);

  const papan = kanvas(lebar, tinggi);
  konteks2d(papan).drawImage(bitmap, 0, 0, lebar, tinggi);
  const { data } = konteks2d(papan).getImageData(0, 0, lebar, tinggi);
  const jumlah = lebar * tinggi;
  const masukan = new Float32Array(3 * jumlah);
  for (let i = 0; i < jumlah; i++) {
    const dasar = i * 4;
    masukan[i] = (data[dasar] / 255 - RATA) / SIMPANGAN;
    masukan[jumlah + i] = (data[dasar + 1] / 255 - RATA) / SIMPANGAN;
    masukan[2 * jumlah + i] = (data[dasar + 2] / 255 - RATA) / SIMPANGAN;
  }
  return {
    tensor: new ort.Tensor("float32", masukan, [1, 3, tinggi, lebar]),
    lebar,
    tinggi,
  };
}

const ALPHA_BAWAH = 8;
const ALPHA_ATAS = 247;

/**
 * Rapikan masker: median 5x5 membuang bintik latar, kontras alpha menghapus
 * sisa latar samar di tepi, lalu erosi 1 px memotong garis latar tipis.
 * Samakan dengan jalur server agar hasil cadangan tidak berbeda jauh.
 */
function rapikanMask(sumber: Float32Array | Uint8Array, lebar: number, tinggi: number): Uint8Array {
  const jumlah = lebar * tinggi;
  const mentah = new Uint8Array(jumlah);
  for (let i = 0; i < jumlah; i++) {
    const nilai = Number(sumber[i]);
    mentah[i] = nilai <= 1 ? Math.round(Math.min(1, Math.max(0, nilai)) * 255) : Math.round(Math.min(255, Math.max(0, nilai)));
  }

  const jendela = new Uint8Array(25);
  const setelahMedian = new Uint8Array(jumlah);
  for (let y = 0; y < tinggi; y++) {
    for (let x = 0; x < lebar; x++) {
      let k = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const yy = Math.min(tinggi - 1, Math.max(0, y + dy));
        for (let dx = -2; dx <= 2; dx++) {
          jendela[k++] = mentah[yy * lebar + Math.min(lebar - 1, Math.max(0, x + dx))];
        }
      }
      for (let a = 1; a < 25; a++) {
        const nilai = jendela[a];
        let b = a - 1;
        while (b >= 0 && jendela[b] > nilai) {
          jendela[b + 1] = jendela[b];
          b--;
        }
        jendela[b + 1] = nilai;
      }
      setelahMedian[y * lebar + x] = jendela[12];
    }
  }

  const skalaAlpha = 255 / (ALPHA_ATAS - ALPHA_BAWAH);
  const setelahRegang = new Uint8Array(jumlah);
  for (let i = 0; i < jumlah; i++) {
    const nilai = (setelahMedian[i] - ALPHA_BAWAH) * skalaAlpha;
    setelahRegang[i] = nilai <= 0 ? 0 : nilai >= 255 ? 255 : nilai;
  }

  const hasil = new Uint8Array(jumlah);
  for (let y = 0; y < tinggi; y++) {
    for (let x = 0; x < lebar; x++) {
      let minimum = 255;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.min(tinggi - 1, Math.max(0, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const nilai = setelahRegang[yy * lebar + Math.min(lebar - 1, Math.max(0, x + dx))];
          if (nilai < minimum) minimum = nilai;
        }
      }
      hasil[y * lebar + x] = minimum;
    }
  }
  return hasil;
}

function keBlob(target: HTMLCanvasElement | OffscreenCanvas) {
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
    lapor({ tahap: "memprediksi", persen: 0.4, pesan: "Menghitung topeng latar…" });
    const { tensor, lebar, tinggi } = await keTensor(ort, bitmap);
    const keluaran = await sesi.run({ [sesi.inputNames[0]]: tensor }).catch((galatJalan) => {
      console.error("[hapus-latar] inferensi gagal:", typeof galatJalan, galatJalan);
      throw new Error(
        "Inferensi gagal di peramban ini (memori tidak cukup). Coba gambar lebih kecil atau peramban lain.",
      );
    });

    const keluaranPertama = keluaran[sesi.outputNames[0]] as { data: Float32Array | Uint8Array; dims?: readonly number[] };
    const dataAlpha = keluaranPertama.data;
    const lebarMask = keluaranPertama.dims?.[3] ?? lebar;
    const tinggiMask = keluaranPertama.dims?.[2] ?? tinggi;

    lapor({ tahap: "menyelesaikan", persen: 0.7, pesan: "Merapikan tepi…" });
    const alphaRapi = rapikanMask(dataAlpha, lebarMask, tinggiMask);
    const papanMask = kanvas(lebarMask, tinggiMask);
    const konteksMask = konteks2d(papanMask);
    const gambarMask = konteksMask.createImageData(lebarMask, tinggiMask);
    for (let i = 0; i < alphaRapi.length; i++) {
      const dasar = i * 4;
      gambarMask.data[dasar] = 255;
      gambarMask.data[dasar + 1] = 255;
      gambarMask.data[dasar + 2] = 255;
      gambarMask.data[dasar + 3] = alphaRapi[i];
    }
    konteksMask.putImageData(gambarMask, 0, 0);

    const sisiMaks = Math.max(bitmap.width, bitmap.height);
    const faktor = sisiMaks > BATAS_SISI ? BATAS_SISI / sisiMaks : 1;
    const lebarHasil = Math.round(bitmap.width * faktor);
    const tinggiHasil = Math.round(bitmap.height * faktor);

    const papanHasil = kanvas(lebarHasil, tinggiHasil);
    const konteksHasil = konteks2d(papanHasil);
    konteksHasil.imageSmoothingEnabled = true;
    konteksHasil.imageSmoothingQuality = "high";
    konteksHasil.drawImage(bitmap, 0, 0, lebarHasil, tinggiHasil);

    const papanAlpha = kanvas(lebarHasil, tinggiHasil);
    const konteksAlpha = konteks2d(papanAlpha);
    konteksAlpha.imageSmoothingEnabled = true;
    konteksAlpha.imageSmoothingQuality = "high";
    konteksAlpha.drawImage(papanMask, 0, 0, lebarMask, tinggiMask, 0, 0, lebarHasil, tinggiHasil);

    konteksHasil.globalCompositeOperation = "destination-in";
    konteksHasil.drawImage(papanAlpha, 0, 0);

    lapor({ tahap: "menyelesaikan", persen: 0.9, pesan: "Menyiapkan PNG transparan…" });
    const blob = await keBlob(papanHasil);
    return { blob, lebar: lebarHasil, tinggi: tinggiHasil };
  } finally {
    bitmap.close();
  }
}
