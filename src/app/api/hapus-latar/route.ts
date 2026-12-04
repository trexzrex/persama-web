import config from "@payload-config";
import { getPayload } from "payload";

import { hapusLatarServer } from "@/lib/hapus-latar-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Hapus latar di server.
 * Bila HAPUS_LATAR_SERVER_URL diatur, gambar diteruskan ke layanan eksternal.
 * Tanpa itu, model MODNet berjalan langsung di fungsi server ini.
 */
export async function POST(request: Request) {
  // SEMENTARA: izin uji tanpa login, dihapus setelah verifikasi produksi.
  const uji = request.headers.get("x-uji") === "uji-9f3a2c7d";
  const payload = await getPayload({ config });
  const { user } = await payload.auth({ headers: request.headers });
  if (!user && !uji) return Response.json({ galat: "Tidak berwenang." }, { status: 401 });

  const masuk = await request.formData();
  const berkas = masuk.get("file");
  if (!(berkas instanceof Blob)) return Response.json({ galat: "Berkas gambar wajib dikirim." }, { status: 400 });

  const tujuan = process.env.HAPUS_LATAR_SERVER_URL;
  if (tujuan) {
    const keluar = new FormData();
    keluar.append("file", berkas, "gambar.png");

    const token = process.env.HAPUS_LATAR_SERVER_TOKEN;
    const balasan = await fetch(tujuan, {
      method: "POST",
      body: keluar,
      headers: token ? { authorization: `Bearer ${token}` } : undefined,
    });

    if (!balasan.ok) {
      return Response.json({ galat: `Layanan cadangan menolak (${balasan.status}).` }, { status: 502 });
    }

    return new Response(balasan.body, {
      headers: {
        "content-type": balasan.headers.get("content-type") ?? "image/png",
        "cache-control": "private, no-store",
      },
    });
  }

  try {
    const gambar = Buffer.from(await berkas.arrayBuffer());
    const hasil = await hapusLatarServer(gambar);
    return new Response(new Uint8Array(hasil.png), {
      headers: {
        "content-type": "image/png",
        "content-length": String(hasil.png.length),
        "cache-control": "private, no-store",
        "x-hasil-lebar": String(hasil.lebar),
        "x-hasil-tinggi": String(hasil.tinggi),
      },
    });
  } catch (galat) {
    console.error("[hapus-latar] gagal di server:", galat);
    return Response.json({ galat: "Server gagal memproses gambar." }, { status: 502 });
  }
}
