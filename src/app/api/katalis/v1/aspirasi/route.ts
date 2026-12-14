import { authorizedStudentService, studentConfig } from '@/lib/katalis-student-access';
import { aspirationOperation, studentPool } from '@/lib/katalis-student-store';
import { applicationEnabled, applicationRequestAllowed } from '@/lib/katalis-local';

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  if (applicationEnabled() && !applicationRequestAllowed(request)) return reply({ status: 'unavailable' }, 404);
  const settings = studentConfig();
  if (!settings || !authorizedStudentService(request.headers.get('authorization'), settings)) return reply({ status: 'unavailable' }, 404);
  const length = Number(request.headers.get('content-length'));
  if (!Number.isSafeInteger(length) || length < 2 || length > 8192 || request.headers.get('content-type') !== 'application/json') {
    return reply({ status: 'invalid' }, 400);
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return reply({ status: 'invalid' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ status: 'invalid' }, 400);
  try {
    return reply(await aspirationOperation(studentPool(settings), settings, body as Record<string, unknown>));
  } catch {
    return reply({ status: 'unavailable' }, 503);
  }
}
