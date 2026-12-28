import { postgresAdapter } from "@payloadcms/db-postgres";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { s3Storage } from "@payloadcms/storage-s3";
import { id } from "@payloadcms/translations/languages/id";
import path from "path";
import { buildConfig } from "payload";
import { fileURLToPath } from "url";
import sharp from "sharp";

import { Divisi } from "./collections/Divisi";
import { Ekstrakurikuler } from "./collections/Ekstrakurikuler";
import { Event } from "./collections/Event";
import { KatalisLomba } from "./collections/KatalisLomba";
import { Media } from "./collections/Media";
import { Pengurus } from "./collections/Pengurus";
import { Periode } from "./collections/Periode";
import { Tabloid } from "./collections/Tabloid";
import { Users } from "./collections/Users";
import { PengaturanSitus } from "./globals/PengaturanSitus";
import { productionCatalogEnabled } from "./lib/katalis-catalog-access";
import { applicationEnabled, APPLICATION_DATABASE, catalogEnabled } from "./lib/katalis-local";
import { studentConfig } from "./lib/katalis-student-access";
import { registrationConfig } from "./lib/katalis-registration-access";

const filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(filename);

const localKatalisApplication = applicationEnabled();
const katalisStudent = studentConfig();
const liveKatalisRegistration = Boolean(registrationConfig());
if ((process.env.KATALIS_LOCAL_APPLICATION === '1' || process.env.DATABASE_URI === APPLICATION_DATABASE) &&
    (!localKatalisApplication || !katalisStudent)) {
  throw new Error('Mode pengajuan uji membutuhkan kedua flag, kredensial siswa uji, dan database katalis_application_test di loopback.');
}
const localKatalisCatalog = catalogEnabled();
const localKatalisStudent = katalisStudent?.origin === 'http://127.0.0.1:3117';
if (process.env.KATALIS_LOCAL_STUDENT === '1' && !localKatalisStudent) {
  throw new Error('Mode akun siswa lokal hanya memakai PostgreSQL uji di loopback.');
}
const r2Enabled = !localKatalisCatalog && !localKatalisStudent && Boolean(
  process.env.R2_BUCKET &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_ENDPOINT,
);

export default buildConfig({
  admin: {
    user: Users.slug,
    theme: "light",
    components: {
      header: ["@/components/admin/TombolKembali"],
      graphics: {
        Logo: "@/components/admin/IdentitasAdmin#LogoAdmin",
        Icon: "@/components/admin/IdentitasAdmin#IkonAdmin",
      },
      beforeLogin: ["@/components/admin/IdentitasAdmin#PengantarLogin"],
      beforeDashboard: ["@/components/admin/RingkasanAdmin"],
      beforeNavLinks: ["@/components/admin/IdentitasAdmin#TautanDashboard"],
      afterNavLinks: [
        "@/components/admin/TautanKatalisAdmin#default",
        ...(katalisStudent ? ["@/components/admin/AspirasiKatalisAdmin#TautanAspirasiKatalis"] : []),
        "@/components/admin/IdentitasAdmin#TautanSitus",
      ],
      views: {
        dashboard: { Component: "@/components/admin/TampilanUtamaAdmin#DashboardUtama" },
        login: { Component: "@/components/admin/TampilanUtamaAdmin#LoginUtama" },
        ...(katalisStudent ? { kalender: { Component: "@/components/admin/KalenderAdmin#default", path: "/kalender", meta: { title: "Kalender Akademik" } } } : {}),
        penyimpanan: {
          Component: "@/components/admin/PenyimpananAdmin#default",
          path: "/penyimpanan",
          meta: { title: "Penyimpanan" },
        },
        imporSiswa: {
          Component: "@/components/admin/ImporSiswaAdmin#default",
          path: "/impor-siswa",
          meta: { title: "Data siswa", robots: "noindex, nofollow" },
        },
        forgot: {
          Component: "@/components/admin/LupaSandi#default",
          path: "/forgot",
          meta: { title: "Lupa Kata Sandi" },
        },
        ...(localKatalisApplication ? {
          pengajuanUji: {
            Component: "@/components/admin/PengajuanUjiAdmin#default",
            path: "/pengajuan-uji",
            meta: { title: "Pengajuan Uji KATALIS" },
          },
        } : {}),
        ...(liveKatalisRegistration ? {
          pendaftaranKatalis: {
            Component: "@/components/admin/PendaftaranKatalisAdmin#default",
            path: "/pendaftaran-katalis",
            meta: { title: "Pengajuan KATALIS", robots: "noindex, nofollow" },
          },
        } : {}),
        ...(katalisStudent ? {
          aspirasiKatalis: {
            Component: "@/components/admin/AspirasiKatalisAdmin#default",
            path: "/aspirasi-katalis",
            meta: { title: "Aspirasi siswa", robots: "noindex, nofollow" },
          },
        } : {}),
      },
    },
    importMap: {
      baseDir: path.resolve(dirname),
    },
    meta: {
      titleSuffix: " · PERSAMA",
    },
  },
  i18n: {
    supportedLanguages: { id },
    fallbackLanguage: "id",
  },
  collections: [
    Periode,
    Pengurus,
    Divisi,
    Event,
    Tabloid,
    Ekstrakurikuler,
    Media,
    Users,
    ...(localKatalisCatalog || localKatalisApplication || productionCatalogEnabled() || liveKatalisRegistration ? [KatalisLomba] : []),
  ],
  globals: [PengaturanSitus],
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || "",
  typescript: {
    outputFile: path.resolve(dirname, "payload-types.ts"),
  },
  db: postgresAdapter({
    // Skema hanya berubah lewat migrasi eksplisit. Mencegah `next dev` menghapus
    // tabel/kolom produksi saat config tidak lagi mendeklarasikannya.
    push: false,
    pool: {
      connectionString: process.env.DATABASE_URI || "",
      ssl: localKatalisStudent ? false : katalisStudent?.ca ? { ca: katalisStudent.ca, rejectUnauthorized: true } : { rejectUnauthorized: false },
    },
  }),
  sharp,
  plugins: [
    s3Storage({
      enabled: r2Enabled,
      clientUploads: true,
      collections: {
        media: {
          disablePayloadAccessControl: true,
          generateFileURL: ({ filename: file, prefix }) => {
            const key = prefix ? `${prefix}/${file}` : file;
            const base = (process.env.R2_PUBLIC_URL || "").replace(/\/$/, "");
            return `${base}/${key}`;
          },
        },
      },
      bucket: process.env.R2_BUCKET || "",
      config: {
        credentials: {
          accessKeyId: process.env.R2_ACCESS_KEY_ID || "",
          secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || "",
        },
        region: "auto",
        endpoint: process.env.R2_ENDPOINT,
        forcePathStyle: true,
      },
    }),
  ],
});
