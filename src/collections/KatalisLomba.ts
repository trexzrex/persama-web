import type { Access, CollectionConfig } from "payload";
import { array as validateArray } from "payload/shared";

import { applicationEnabled, APPLICATION_SLUG, catalogEnabled } from "../lib/katalis-local";

const dateFormat = /^\d{4}-\d{2}-\d{2}$/;
const slugFormat = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const exampleSlugs = ["tantangan-inovasi-kimia", "tantangan-poster-sains"];

export function isKatalisSlug(value: string) {
  return value.length <= 80 && slugFormat.test(value) && !exampleSlugs.includes(value);
}

export function isCalendarDate(value: unknown) {
  if (typeof value !== "string" || !dateFormat.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isHttpsUrl(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("https://")) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

const pengelolaKatalog: Access = ({ req: { user } }) => {
  if (catalogEnabled()) return Boolean(user);
  const publisher = process.env.KATALIS_PUBLISHER_ID;
  return Boolean(publisher && user?.collection === "users" && String(user.id) === publisher);
};

export const KatalisLomba: CollectionConfig = {
  slug: "katalis-lomba",
  labels: { singular: "Lomba KATALIS", plural: "Lomba KATALIS" },
  admin: {
    useAsTitle: "title",
    group: "KATALIS",
    defaultColumns: ["title", "registrationDeadline", "_status"],
    description: catalogEnabled()
      ? "Gunakan data fiktif untuk uji lokal. Simpan draf untuk memeriksa isinya sebelum terbit."
      : "Kedua jalur tampil di KATALIS setelah terbit. Jalur lewat sekolah hanya menampilkan informasi dan cek jadwal. Periksa tautan resmi dan tanggal wajib hadir sebelum terbit.",
  },
  access: {
    create: pengelolaKatalog,
    read: pengelolaKatalog,
    update: pengelolaKatalog,
    delete: pengelolaKatalog,
    readVersions: pengelolaKatalog,
  },
  ...(applicationEnabled() ? {
    access: {
      create: () => false, update: () => false, delete: () => false, readVersions: () => false,
      read: ({ req: { user } }) => user ? { slug: { equals: APPLICATION_SLUG } } : false,
    },
  } satisfies Partial<CollectionConfig> : {}),
  versions: { drafts: true, maxPerDoc: 20 },
  fields: [
    { name: "title", label: "Judul lomba", type: "text", required: true, maxLength: 140 },
    {
      name: "slug", label: "Alamat halaman", type: "text", required: true, unique: true, maxLength: 80,
      admin: { description: "Huruf kecil, angka, dan tanda hubung. Contoh: lomba-poster-2026." },
      validate: (value: unknown) => (typeof value === "string" && isKatalisSlug(value)) || "Gunakan alamat unik berupa huruf kecil, angka, dan tanda hubung.",
    },
    { name: "category", label: "Kategori", type: "text", required: true, maxLength: 80 },
    { name: "summary", label: "Ringkasan untuk katalog", type: "textarea", required: true, maxLength: 240 },
    { name: "description", label: "Tentang lomba", type: "textarea", required: true, maxLength: 4000 },
    { name: "organizer", label: "Penyelenggara", type: "text", required: true, maxLength: 160 },
    { name: "requirements", label: "Syarat peserta", type: "textarea", required: true, maxLength: 2000 },
    { name: "fee", label: "Biaya (jika diketahui)", type: "text", maxLength: 120 },
    {
      name: "sourceUrl", label: "Tautan informasi penyelenggara", type: "text", required: true, maxLength: 2048,
      validate: (value: unknown) => isHttpsUrl(value) || "Masukkan tautan HTTPS informasi penyelenggara.",
    },
    {
      name: "registrationMode", label: "Jalur pendaftaran", type: "select", required: true,
      options: [{ label: "Langsung ke penyelenggara", value: "mandiri" }, { label: "Lewat sekolah", value: "sekolah" }],
    },
    {
      name: "registrationUrl", label: "Tautan pendaftaran resmi", type: "text", maxLength: 2048,
      admin: { description: catalogEnabled() ? "Gunakan https://example.test/daftar untuk simulasi." : "Wajib untuk jalur mandiri. Gunakan tautan resmi penyelenggara." },
      validate: (value: unknown, { siblingData }: { siblingData?: { registrationMode?: unknown } }) => {
        if (siblingData?.registrationMode !== "mandiri" && !value) return true;
        return isHttpsUrl(value) || "Masukkan tautan HTTPS pendaftaran penyelenggara untuk jalur mandiri.";
      },
    },
    {
      name: "registrationDeadline", label: "Tenggat pendaftaran", type: "text", required: true,
      admin: { description: "Tanggal WITA, format YYYY-MM-DD. Contoh: 2026-11-20." },
      validate: (value: unknown) => isCalendarDate(value) || "Masukkan tanggal yang valid dengan format YYYY-MM-DD.",
    },
    {
      name: "attendanceStages", label: "Tanggal wajib hadir", type: "array", required: true, minRows: 1, maxRows: 30,
      labels: { singular: "Tahap", plural: "Tahap" },
      validate: (value, options) => {
        // Payload's browser form can validate a row count; publication must validate actual rows.
        if (options.req.payload.db && (!Array.isArray(value) || value.some(row => !row || typeof row !== "object" || Array.isArray(row)))) {
          return "Isi daftar tahap wajib hadir sebelum menerbitkan lomba.";
        }
        return validateArray(value, options);
      },
      fields: [
        { name: "name", label: "Nama tahap", type: "text", required: true, maxLength: 100 },
        {
          name: "date", label: "Tanggal tahap", type: "text",
          admin: { description: "Format YYYY-MM-DD. Kosongkan jika belum diumumkan." },
          validate: (value: unknown) => value == null || value === "" || isCalendarDate(value) || "Masukkan tanggal yang valid dengan format YYYY-MM-DD.",
        },
      ],
    },
  ],
};
