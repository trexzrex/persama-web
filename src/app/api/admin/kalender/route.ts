import config from '@payload-config'
import { getPayload } from 'payload'
import { changeCalendar, enabled } from '@/lib/kalender'
import { studentConfig } from '@/lib/katalis-student-access'

export async function POST(request: Request) {
  if (!enabled) return new Response(null, { status: 404 })
  const origin = request.headers.get('origin')
  if (!origin || origin !== studentConfig()?.origin || new URL(origin).host !== request.headers.get('host')) return new Response(null, { status: 403 })
  const size = Number(request.headers.get('content-length'))
  if (!(size > 0 && size <= 2_010_000)) return new Response(null, { status: 413 })
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: request.headers })
  if (user?.collection !== 'users') return new Response(null, { status: 403 })
  let status = 'ok'
  try {
    const form = await request.formData()
    const file = form.get('file')
    await changeCalendar(form, file instanceof File ? Buffer.from(await file.arrayBuffer()) : undefined)
  } catch { status = 'error' }
  return new Response(null, { status: 303, headers: { Location: `/admin/kalender?status=${status}`, 'Cache-Control': 'no-store' } })
}
