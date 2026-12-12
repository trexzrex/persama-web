import Link from "next/link";
import type { TypedUser } from "payload";

import { studentConfig } from "@/lib/katalis-student-access";
import { TautanPendaftaranKatalis } from "@/components/admin/PendaftaranKatalisAdmin";

/**
 * Tautan layar KATALIS di nav admin. Koleksi Lomba KATALIS memakai grup
 * "KATALIS" dan menjadi grup terakhir, sehingga tautan ini yang dirender
 * setelah grup tampak menyatu di bawah Lomba KATALIS.
 */
export default async function TautanKatalisAdmin({ user }: { user?: TypedUser | null }) {
  const pengajuan = await TautanPendaftaranKatalis({ user });
  const sandi = user && studentConfig() ? (
    <Link className="nav__link" href="/admin/kata-sandi-siswa" prefetch={false}>
      <span className="nav__link-label">Kata sandi siswa</span>
    </Link>
  ) : null;
  if (!pengajuan && !sandi) return null;
  return <div style={{ marginBottom: "var(--base, 10px)" }}>{pengajuan}{sandi}</div>;
}
