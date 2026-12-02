import config from '@payload-config';
import { getPayload } from 'payload';

import { authorizedStudentService, studentConfig } from '@/lib/katalis-student-access';
import { studentOperation } from '@/lib/katalis-student-store';

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const settings = studentConfig();
  if (!settings || !authorizedStudentService(request.headers.get('authorization'), settings)) return reply({ status: 'unavailable' }, 404);
  const length = Number(request.headers.get('content-length'));
  if (!Number.isSafeInteger(length) || length < 2 || length > 4096 || request.headers.get('content-type') !== 'application/json') {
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
    const payload = await getPayload({ config });
    return reply(await studentOperation(payload.db.pool, settings, body as Record<string, unknown>));
  } catch {
    return reply({ status: 'unavailable' }, 503);
  }
}
