import { applicationEnabled, applicationLiveEnabled, applicationRequestAllowed, APPLICATION_SLUG } from '@/lib/katalis-local';
import { applicationOperation } from '@/lib/katalis-application-store';
import { authorizedStudentService, STUDENT_PROOF, studentConfig } from '@/lib/katalis-student-access';

function reply(status: number, data: unknown = { status: 'unavailable' }) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  if (!(applicationEnabled() || applicationLiveEnabled()) || !applicationRequestAllowed(request)) return reply(404);
  const settings = studentConfig();
  if (!settings || !authorizedStudentService(request.headers.get('authorization'), settings)) return reply(404);

  const invalid = () => reply(200, { status: 'invalid' });
  const length = request.headers.get('content-length');
  if ((length !== null && (!/^\d+$/.test(length) || Number(length) > 4096)) ||
      request.headers.get('content-type') !== 'application/json') return invalid();
  // Limit chunked requests too; don't let a missing header bypass the cap.
  const reader = request.body?.getReader();
  if (!reader) return invalid();
  let body: unknown;
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let json = '';
    let bytes = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 4096) {
        await reader.cancel();
        return invalid();
      }
      json += decoder.decode(chunk.value, { stream: true });
    }
    body = JSON.parse(json + decoder.decode());
  } catch {
    return invalid();
  } finally {
    reader.releaseLock();
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid();
  const { action, session, slug, group } = body as Record<string, unknown>;
  if (slug !== APPLICATION_SLUG) return reply(404);
  if ((action !== 'status' && action !== 'submit') || typeof session !== 'string' || !STUDENT_PROOF.test(session)) return invalid();
  try {
    return reply(200, await applicationOperation(settings, action, session, group));
  } catch {
    return reply(503);
  }
}
