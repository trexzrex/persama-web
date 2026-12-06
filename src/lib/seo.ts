/** Alamat kanonis situs, tanpa garis miring di akhir. */
export const ALAMAT_SITUS = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://persama.my.id"
).replace(/\/+$/, "");

/** Metadata canonical untuk satu jalur, misal "/divisi". */
export function kanonik(jalur: string) {
  const bersih = jalur === "/" ? "" : jalur.replace(/\/+$/, "");
  return { canonical: `${ALAMAT_SITUS}${bersih || "/"}` };
}

/** Ubah alamat media relatif menjadi absolut untuk metadata/JSON-LD. */
export function absolut(url?: string | null): string | undefined {
  if (!url?.trim()) return undefined;
  if (/^https?:\/\//i.test(url)) return url;
  return `${ALAMAT_SITUS}${url.startsWith("/") ? "" : "/"}${url}`;
}
