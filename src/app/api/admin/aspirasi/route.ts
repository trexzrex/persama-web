import config from '@payload-config';
import { getPayload } from 'payload';
import { studentConfig } from '@/lib/katalis-student-access';
import { studentPool } from '@/lib/katalis-student-store';
import { aspirationPage, boardParams, statuses } from '@/components/admin/aspiration-board';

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
  const validStatuses: readonly string[] = statuses;
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) ||
      typeof current !== 'string' || !validStatuses.includes(current) || typeof action !== 'string' ||
      !(validStatuses.includes(action) || (action === 'hapus' && form?.get('konfirmasi') === 'ya'))) {
    return new Response(null, { status: 400 });
  }
  const params = boardParams({ baru: aspirationPage(form?.get('baru')), dibaca: aspirationPage(form?.get('dibaca')),
    ditindak: aspirationPage(form?.get('ditindak')) });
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
