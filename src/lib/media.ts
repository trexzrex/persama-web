import type { Media, MediaRel } from "./types";

type UkuranGambar = "thumbnail" | "kartu" | "hero" | "asli";

export function mediaObjek(nilai: MediaRel): Media | null {
  return nilai && typeof nilai === "object" ? nilai : null;
}

export function alamatMedia(nilai: MediaRel, ...ukuran: UkuranGambar[]): string | null {
  const media = mediaObjek(nilai);
  if (!media) return null;

  const turunan = ukuran.map((nama) => nama === "asli" ? media.url : media.sizes?.[nama]?.url);
  const url = turunan.find(Boolean) || media.url || null;
  if (!url || !media.updatedAt || !media.mimeType?.startsWith("image/")) return url;

  // Payload menyimpan hasil edit di jalur yang sama. Versi baru melewati cache gambar lama.
  const indeksFragmen = url.indexOf("#");
  const alamat = indeksFragmen < 0 ? url : url.slice(0, indeksFragmen);
  const fragmen = indeksFragmen < 0 ? "" : url.slice(indeksFragmen);
  const indeksKueri = alamat.indexOf("?");
  const jalur = indeksKueri < 0 ? alamat : alamat.slice(0, indeksKueri);
  const kueri = new URLSearchParams(indeksKueri < 0 ? "" : alamat.slice(indeksKueri + 1));
  kueri.set("v", media.updatedAt);
  return `${jalur}?${kueri}${fragmen}`;
}
