import { readKatalisCatalog } from "@/lib/katalis-catalog";

export async function GET(request: Request) {
  return readKatalisCatalog(request);
}
