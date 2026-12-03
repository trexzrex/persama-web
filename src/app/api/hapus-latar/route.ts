import config from "@payload-config";
import { getPayload } from "payload";

export const dynamic = "force-dynamic";

/**
 * Jalur cadangan server: teruskan gambar ke layanan segmentasi milik sendiri.
 * Aktif hanya bila HAPUS_LATAR_SERVER_URL diatur; tanpa itu panel memakai model di peramban.
 */
export async function POST(request: Request) {
  const payload = await getPayload({ config });
  const { user } = await payload.auth({ headers: request.headers });
  if (!user) return Response.json({ galat: "Tidak berwenang." }, { status: 401 });

  const tujuan = process.env.HAPUS_LATAR_SERVER_URL;
  if (!tujuan) return Response.json({ galat: "Layanan server belum dikonfigurasi." }, { status: 501 });

  const masuk = await request.formData();
  const berkas = masuk.get("file");
  if (!(berkas instanceof Blob)) return Response.json({ galat: "Berkas gambar wajib dikirim." }, { status: 400 });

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
