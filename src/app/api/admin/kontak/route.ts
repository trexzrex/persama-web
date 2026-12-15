import config from '@payload-config';
import { getPayload } from 'payload';
import { contactsCsv, contactsWorkbook } from '@/lib/katalis-contacts';
import { decryptPhone } from '@/lib/katalis-directory';
import { studentConfig } from '@/lib/katalis-student-access';
import { studentPool } from '@/lib/katalis-student-store';

export async function POST(request: Request) {
  const settings = studentConfig();
  if (!settings || request.headers.get('origin') !== settings.origin) return new Response(null, { status: 403 });
  const payload = await getPayload({ config });
  const { user } = await payload.auth({ headers: request.headers });
  if (user?.collection !== 'users') return new Response(null, { status: 403 });
  const { rows } = await studentPool(settings).query<{ name: string | null; digest: string; encrypted: string }>(
    `SELECT official_name AS name, nis_digest AS digest, phone_encrypted AS encrypted
     FROM katalis_private.student WHERE enabled AND phone_encrypted IS NOT NULL ORDER BY official_name, id`);
  const contacts = rows.flatMap(({ name, digest, encrypted }) => {
    const phone = decryptPhone(settings.key, digest, encrypted);
    return phone ? [{ name, phone }] : [];
  });
  if (new URL(request.url).searchParams.get('format') === 'xlsx') {
    return new Response(new Uint8Array(await contactsWorkbook(contacts)), { headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Cache-Control': 'private, no-store', 'Content-Disposition': 'attachment; filename="kontak-katalis.xlsx"',
    } });
  }
  return new Response(contactsCsv(contacts), { headers: {
    'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'private, no-store',
    'Content-Disposition': 'attachment; filename="kontak-katalis.csv"',
  } });
}
