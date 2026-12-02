import { registrationConfig, registrationDecisionsEnabled, registrationIntakeEnabled, registrationRequestAllowed } from './katalis-registration-access';
import { registrationEnvelope, type RegistrationEnvelope, type RegistrationReply } from './katalis-registration-policy';
import { authorizedStudentService, type StudentConfig } from './katalis-student-access';

const MAX_BYTES = 32 * 1024;

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function readJson(request: Request): Promise<unknown> {
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json' || !request.body) return null;
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_BYTES)) return null;

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) return null;
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch {
    return null;
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function registrationResponse(
  request: Request,
  env: NodeJS.ProcessEnv,
  operation: (settings: StudentConfig, envelope: RegistrationEnvelope, intake: boolean, decisions: boolean) => Promise<RegistrationReply>,
) {
  const settings = registrationConfig(env);
  if (!settings || !registrationRequestAllowed(request) || !authorizedStudentService(request.headers.get('authorization'), settings)) {
    return reply({ status: 'unavailable' }, 404);
  }
  const intake = registrationIntakeEnabled(env);
  const decisions = registrationDecisionsEnabled(env);
  if (!intake && !decisions) return reply({ status: 'closed' });
  const envelope = registrationEnvelope(await readJson(request));
  if (!intake && (typeof envelope === 'string' || envelope.action === 'submit')) return reply({ status: 'closed' });
  if (typeof envelope === 'string') return reply({ status: envelope });
  if (envelope.action === 'list' && !decisions) return reply({ status: 'closed' });
  try {
    return reply(await operation(settings, envelope, intake, decisions));
  } catch {
    return reply({ status: 'unavailable' }, 503);
  }
}
