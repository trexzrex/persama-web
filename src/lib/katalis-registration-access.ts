import { studentConfig } from './katalis-student-access';

const productionOrigin = 'https://persama.my.id';
const productionHost = 'persama.my.id';

export function registrationConfig(env = process.env) {
  if (env.KATALIS_LOCAL_CATALOG === '1') return null;
  const settings = studentConfig(env);
  return settings?.origin === productionOrigin ? settings : null;
}

// Registration is part of the live service whenever a production student
// configuration exists. There is no separate kill switch any more.
export function registrationIntakeEnabled() {
  return true;
}

export function registrationDecisionsEnabled() {
  return true;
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
