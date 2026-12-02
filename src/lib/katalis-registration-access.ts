import { studentConfig } from './katalis-student-access';

const productionOrigin = 'https://persama.my.id';
const productionHost = 'persama.my.id';

export function registrationConfig(env = process.env) {
  if (env.KATALIS_LOCAL_CATALOG === '1') return null;
  const settings = studentConfig(env);
  return settings?.origin === productionOrigin ? settings : null;
}

// Leave off until the school has a verified student identity flow for applications.
export function registrationIntakeEnabled(env = process.env) {
  return env.KATALIS_REGISTRATION_INTAKE === '1';
}

export function registrationDecisionsEnabled(env = process.env) {
  return env.KATALIS_REGISTRATION_DECISIONS === '1';
}

export function registrationRequestAllowed(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get('host');
  const protocol = request.headers.get('x-forwarded-proto');
  if (host !== null && host !== productionHost) return false;
  if (url.protocol !== 'https:' || (protocol !== null && protocol !== 'https')) return false;
  if (url.origin === productionOrigin) return true;

  // Next can build Request.url from its loopback listener. In that case
  // require both the canonical Host and the HTTPS protocol from the edge.
  return host === productionHost && protocol === 'https' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}
