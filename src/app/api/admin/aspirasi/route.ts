import config from '@payload-config';
import { getPayload } from 'payload';
import { studentConfig } from '@/lib/katalis-student-access';
import { studentPool } from '@/lib/katalis-student-store';

export async function POST(request: Request) {
  const settings = studentConfig();
  if (!settings || request.headers.get('origin') !== settings.origin) return new Response(null, { status: 403 });
  const payload = await getPayload({ config });
  const { user } = await payload.auth({ headers: request.headers });
  if (user?.collection !== 'users') return new Response(null, { status: 403 });
  const form = await request.formData().catch(() => null);
  const id = form?.get('id');
  const current = form?.get('sebelum');
  const action = form?.get('aksi');
  const statuses = ['baru', 'dibaca', 'ditindak'];
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) ||
      typeof current !== 'string' || !statuses.includes(current) || typeof action !== 'string' ||
      !(statuses.includes(action) || (action === 'hapus' && form?.get('konfirmasi') === 'ya'))) {
    return new Response(null, { status: 400 });
  }
  const params = new URLSearchParams();
  const filter = String(form?.get('filter'));
  const page = String(form?.get('halaman'));
  if (statuses.includes(filter)) params.set('status', filter);
  if (/^[1-9]\d{0,5}$/.test(page)) params.set('halaman', page);
  try {
    const pool = studentPool(settings);
    const result = action === 'hapus'
      ? await pool.query('DELETE FROM katalis_private.aspiration WHERE id=$1 AND status=$2', [id, current])
      : await pool.query('UPDATE katalis_private.aspiration SET status=$3 WHERE id=$1 AND status=$2', [id, current, action]);
    params.set('hasil', result.rowCount ? action : 'berubah');
  } catch {
    params.set('hasil', 'galat');
  }
  return new Response(null, { status: 303, headers: { Location: `/admin/aspirasi-katalis?${params}`, 'Cache-Control': 'no-store' } });
}
