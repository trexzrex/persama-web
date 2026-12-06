import type { MetadataRoute } from "next";

import {
  ambilDaftarPeriode,
  ambilDivisi,
  ambilEvent,
  ambilPeriodeAktif,
  ambilTabloid,
} from "@/lib/content";
import { ALAMAT_SITUS } from "@/lib/seo";

export const revalidate = 3600;

type Entri = MetadataRoute.Sitemap[number];

function alamat(jalur: string): string {
  if (jalur === "/") return `${ALAMAT_SITUS}/`;
  return `${ALAMAT_SITUS}${jalur}`;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [periodeAktif, daftarPeriode, events, tabloid] = await Promise.all([
    ambilPeriodeAktif(),
    ambilDaftarPeriode(),
    ambilEvent(),
    ambilTabloid(),
  ]);
  const divisi = await ambilDivisi(periodeAktif?.id);

  const statis: Entri[] = [
    { url: alamat("/"), changeFrequency: "weekly", priority: 1 },
    { url: alamat("/tentang"), changeFrequency: "monthly", priority: 0.8 },
    { url: alamat("/divisi"), changeFrequency: "monthly", priority: 0.9 },
    { url: alamat("/event"), changeFrequency: "weekly", priority: 0.9 },
    { url: alamat("/e-tabloid"), changeFrequency: "monthly", priority: 0.7 },
    {
      url: alamat("/ekstrakurikuler"),
      changeFrequency: "monthly",
      priority: 0.7,
    },
    { url: alamat("/inti-persama"), changeFrequency: "monthly", priority: 0.6 },
    {
      url: alamat("/tentang/arsip"),
      changeFrequency: "monthly",
      priority: 0.6,
    },
  ];

  const halamanDivisi: Entri[] = divisi.map((item) => ({
    url: alamat(`/divisi/${item.slug}`),
    changeFrequency: "monthly",
    priority: 0.8,
  }));

  const halamanEvent: Entri[] = events.map((item) => ({
    url: alamat(`/event/${item.slug}`),
    lastModified: item.tanggalMulai ? new Date(item.tanggalMulai) : undefined,
    changeFrequency: "monthly",
    priority: 0.7,
  }));

  const halamanTabloid: Entri[] = tabloid.map((item) => ({
    url: alamat(`/e-tabloid/${item.slug}`),
    lastModified: item.tanggalTerbit ? new Date(item.tanggalTerbit) : undefined,
    changeFrequency: "yearly",
    priority: 0.6,
  }));

  const halamanArsip: Entri[] = daftarPeriode.map((item) => ({
    url: alamat(`/tentang/arsip/${item.id}`),
    changeFrequency: "yearly",
    priority: 0.5,
  }));

  return [
    ...statis,
    ...halamanDivisi,
    ...halamanEvent,
    ...halamanTabloid,
    ...halamanArsip,
  ];
}
