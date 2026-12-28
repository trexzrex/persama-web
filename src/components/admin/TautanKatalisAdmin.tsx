import type { TypedUser } from "payload";
import Link from 'next/link';

import { TautanPendaftaranKatalis } from "@/components/admin/PendaftaranKatalisAdmin";
import { studentConfig } from "@/lib/katalis-student-access";

/**
 * Tautan layar KATALIS di nav admin. Koleksi Lomba KATALIS memakai grup
 * "KATALIS" dan menjadi grup terakhir, sehingga tautan ini yang dirender
 * setelah grup tampak menyatu di bawah Lomba KATALIS.
 */
export default async function TautanKatalisAdmin({ user }: { user?: TypedUser | null }) {
  const pengajuan = await TautanPendaftaranKatalis({ user });
  const dataSiswa = user && studentConfig() ? (
    // eslint-disable-next-line @next/next/no-html-link-for-pages -- Do not prefetch the private roster.
    <a className="nav__link" href="/admin/impor-siswa"><span className="nav__link-label">Data siswa</span></a>
  ) : null;
  if (!pengajuan && !dataSiswa) return null;
  return (
    <>
      {pengajuan}
      {dataSiswa}
      {dataSiswa && <Link className="nav__link" href="/admin/kalender"><span className="nav__link-label">Kalender Akademik</span></Link>}
    </>
  );
}
