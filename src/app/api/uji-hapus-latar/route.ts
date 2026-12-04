import { hapusLatarServer } from "@/lib/hapus-latar-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (request.headers.get("x-uji") !== "uji-9f3a2c7d") {
    return Response.json({ galat: "tidak berwenang" }, { status: 401 });
  }
  const masuk = await request.formData();
  const berkas = masuk.get("file");
  if (!(berkas instanceof Blob)) return Response.json({ galat: "file wajib" }, { status: 400 });
  const hasil = await hapusLatarServer(Buffer.from(await berkas.arrayBuffer()));
  return new Response(new Uint8Array(hasil.png), {
    headers: {
      "content-type": "image/png",
      "x-hasil-lebar": String(hasil.lebar),
      "x-hasil-tinggi": String(hasil.tinggi),
    },
  });
}
