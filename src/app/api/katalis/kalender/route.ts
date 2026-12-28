import { authorizeCatalog } from '@/lib/katalis-catalog-access'
import { publishedCalendar } from '@/lib/kalender'

export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store' }
  if (!authorizeCatalog(request.headers.get('authorization'))) return new Response(null, { status: 404, headers })
  try {
    return Response.json(await publishedCalendar(), { headers })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
