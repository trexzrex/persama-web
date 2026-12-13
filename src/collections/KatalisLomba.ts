import { ValidationError, type Access, type CollectionConfig, type Field } from "payload";
import { array as validateArray } from "payload/shared";

import { applicationEnabled, APPLICATION_SLUG, catalogEnabled } from "../lib/katalis-local";
import { isCalendarDate, isHttpsUrl, isKatalisSlug } from "../lib/katalis-catalog-fields";
import { registrationConfig } from "../lib/katalis-registration-access";
import { registrationReviewerId, registrationSettingError, validRegistrationDeadline } from "../lib/katalis-registration-policy";

const registrationEnabled = Boolean(registrationConfig());
const picker = { Field: "@/components/admin/TanggalLomba#default" };
const registrationFields: Field[] = [
  {
    name: 'applicationDeadline', label: 'Tenggat pengajuan lewat sekolah (WITA)', type: 'text', maxLength: 16,
    admin: { components: picker, description: 'Pilih tanggal dan jam WITA. Kosongkan untuk menutup pengajuan.' },
    validate: (value: unknown) => value == null || value === '' || validRegistrationDeadline(value) || 'Pilih tanggal dan jam WITA yang valid.',
  },
  {
    name: 'applicationReviewer', label: 'Admin peninjau pengajuan', type: 'relationship', relationTo: 'users', index: true,
    admin: { description: 'Akun ini dapat melihat pengajuan beserta nama siswa. Penugasan berlaku setelah disimpan pada versi terbit.' },
  },
];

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
      : registrationEnabled ? "Periksa sumber resmi dan tahap wajib hadir. Isi tenggat internal dan peninjau untuk membuka pengajuan setelah terbit."
        : "Kedua jalur tampil di KATALIS setelah terbit. Jalur lewat sekolah menampilkan informasi dan cek jadwal. Periksa tautan resmi dan tanggal wajib hadir sebelum terbit.",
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
  ...(registrationEnabled ? {
    hooks: {
      beforeChange: [async ({ data, originalDoc, req }) => {
        const merged = { ...originalDoc, ...data };
        const assigned = merged.applicationReviewer;
        const reviewer = assigned && typeof assigned === 'object' ? assigned.id : assigned;
        const issue = registrationSettingError({ ...merged, applicationReviewer: reviewer });
        if (issue) throw new ValidationError({ collection: 'katalis-lomba', errors: [{ path: issue.field, message: issue.message }] });
        if (reviewer != null && (!registrationReviewerId(reviewer) || !await req.payload.findByID({
          collection: 'users', id: reviewer, req, depth: 0, disableErrors: true, select: { nama: true },
        }))) {
          throw new ValidationError({ collection: 'katalis-lomba', errors: [{ path: 'applicationReviewer', message: 'Pilih akun admin yang masih ada.' }] });
        }
        return data;
      }],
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
      admin: { components: picker, description: "Pilih tanggal tenggat penyelenggara (WITA)." },
      validate: (value: unknown) => isCalendarDate(value) || "Pilih tanggal tenggat yang valid.",
    },
    ...(registrationEnabled ? registrationFields : []),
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
          admin: { components: picker, description: "Kosongkan jika tanggal belum diumumkan." },
          validate: (value: unknown) => value == null || value === "" || isCalendarDate(value) || "Pilih tanggal tahap yang valid.",
        },
      ],
    },
  ],
};
