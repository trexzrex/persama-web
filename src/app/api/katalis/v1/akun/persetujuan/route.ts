import config from '@payload-config';
import { getPayload } from 'payload';

import { officerCanActivate, officerKeyMatches, parseOfficerReference, studentConfig } from '@/lib/katalis-student-access';
import { approveStudent, studentPool } from '@/lib/katalis-student-store';

const noStore = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  const settings = studentConfig();
  if (!settings) return new Response(null, { status: 404, headers: noStore });
  if (request.headers.get('origin') !== settings.origin) return new Response(null, { status: 403, headers: noStore });

  const length = Number(request.headers.get('content-length'));
  const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (!Number.isSafeInteger(length) || length < 1 || length > 2048 || contentType !== 'application/x-www-form-urlencoded') {
    return new Response(null, { status: 400, headers: noStore });
  }

  function back(result: string) {
    return new Response(null, { status: 303, headers: { ...noStore, Location: `/admin/aktivasi-katalis?hasil=${result}#hasil-aktivasi` } });
  }

  try {
    const payload = await getPayload({ config });
    const { user } = await payload.auth({ headers: request.headers });
    if (!user || !officerCanActivate(user, settings)) return new Response(null, { status: 403, headers: noStore });
    const form = await request.formData();
    if (form.get('verified') !== 'yes' || !officerKeyMatches(form.get('officerKey'), settings)) return back('periksa');
    const nis = form.get('nis');
    const reference = parseOfficerReference(form.get('reference'));
    if (typeof nis !== 'string' || !reference) return back('periksa');
    return back(await approveStudent(studentPool(settings), settings, String(user.id), nis.trim(), reference) ? 'disetujui' : 'tidak-disetujui');
  } catch {
    return back('gagal');
  }
}
