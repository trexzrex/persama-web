import type { TypedUser } from "payload";

import { TautanPendaftaranKatalis } from "@/components/admin/PendaftaranKatalisAdmin";

/**
 * Tautan layar KATALIS di nav admin. Koleksi Lomba KATALIS memakai grup
 * "KATALIS" dan menjadi grup terakhir, sehingga tautan ini yang dirender
 * setelah grup tampak menyatu di bawah Lomba KATALIS.
 */
export default async function TautanKatalisAdmin({ user }: { user?: TypedUser | null }) {
  const pengajuan = await TautanPendaftaranKatalis({ user });
  if (!pengajuan) return null;
  return pengajuan;
}
