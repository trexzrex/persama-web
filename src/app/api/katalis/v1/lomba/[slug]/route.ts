import { readKatalisCatalog } from "@/lib/katalis-catalog";

export async function GET(request: Request, { params }: RouteContext<"/api/katalis/v1/lomba/[slug]">) {
  const { slug } = await params;
  return readKatalisCatalog(request, slug);
}
