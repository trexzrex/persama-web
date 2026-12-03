import config from "@payload-config";
import { getPayload } from "payload";

export const dynamic = "force-dynamic";

/**
 * Mengalirkan berkas media ke panel admin lewat origin yang sama.
 * Diperlukan karena kanvas tidak boleh membaca piksel dari CDN yang tanpa header CORS.
 */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return Response.json({ galat: "Parameter id wajib diisi." }, { status: 400 });

  const payload = await getPayload({ config });
  const { user } = await payload.auth({ headers: request.headers });
  if (!user) return Response.json({ galat: "Tidak berwenang." }, { status: 401 });

  let dokumen: { url?: string | null; mimeType?: string | null };
  try {
    const media = await payload.findByID({
      collection: "media",
      id,
      depth: 0,
      overrideAccess: false,
      user,
    });
    dokumen = media as unknown as { url?: string | null; mimeType?: string | null };
  } catch {
    return Response.json({ galat: "Media tidak ditemukan." }, { status: 404 });
  }

  if (!dokumen?.url) return Response.json({ galat: "Media tidak punya berkas." }, { status: 404 });

  const sumber = new URL(dokumen.url, request.url);
  const berkas = await fetch(sumber);
  if (!berkas.ok || !berkas.body) {
    return Response.json({ galat: "Berkas media tidak dapat dibaca." }, { status: 502 });
  }

  return new Response(berkas.body, {
    headers: {
      "content-type": berkas.headers.get("content-type") ?? dokumen.mimeType ?? "application/octet-stream",
      "cache-control": "private, no-store",
      "content-disposition": "inline",
    },
  });
}
