import config from '@payload-config';
import { getPayload } from 'payload';

import { registrationConfig, registrationDecisionsEnabled, registrationRequestAllowed } from '@/lib/katalis-registration-access';
import { registrationApprove, validRegistrationReceiptId, validReviewRevision } from '@/lib/katalis-registration-review';
import { studentPool } from '@/lib/katalis-student-store';

const origin = 'https://persama.my.id';
const panel = '/admin/pendaftaran-katalis';

function reply(status: number, location?: string) {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store', ...(location && { Location: location }) } });
}

export async function POST(request: Request) {
  const settings = registrationConfig();
  if (!settings || !registrationDecisionsEnabled() || !registrationRequestAllowed(request)) return reply(404);
  if (request.headers.get('origin') !== origin) return reply(403);
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') return reply(415);

  const reader = request.body?.getReader();
  if (!reader) return reply(400);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let body = '';
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024) return reply(413);
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } catch {
    return reply(400);
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }

  const form = new URLSearchParams(body);
  const [receipt] = form.getAll('bukti');
  const [confirmed] = form.getAll('konfirmasi');
  const [revision] = form.getAll('revisi');
  if (form.size !== 3 || !validRegistrationReceiptId(receipt) || !validReviewRevision(revision) || confirmed !== 'ya') return reply(400);

  try {
    const payload = await getPayload({ config });
    const { user } = await payload.auth({ headers: request.headers, canSetHeaders: false });
    if (!user) return reply(404);
    const result = await registrationApprove(studentPool(settings), user, receipt, revision);
    if (result === 'unavailable') return reply(404);
    return reply(303, `${panel}?keputusan=${result === 'approved' ? 'tersimpan' : 'berubah'}#hasil-keputusan`);
  } catch {
    return reply(503);
  }
}
