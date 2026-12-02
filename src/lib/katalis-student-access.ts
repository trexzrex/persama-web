import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const fixtureDatabase = 'postgresql://katalis_fixture@127.0.0.1:55431/katalis_student_test?sslmode=disable';
export const STUDENT_PROOF = /^[a-f0-9]{64}$/;
export const STUDENT_NIS = /^[0-9]{1,20}$/;

export type StudentConfig = NonNullable<ReturnType<typeof studentConfig>>;

export function studentOfficerIds(value = process.env.KATALIS_STUDENT_OFFICER_IDS) {
  if (!value || !/^[1-9][0-9]*(?:,[1-9][0-9]*)*$/.test(value)) return [];
  const ids = value.split(',').map(Number);
  return ids.every(Number.isSafeInteger) ? [...new Set(ids)] : [];
}

export function studentConfig(env = process.env) {
  const { KATALIS_STUDENT_TOKEN: token, KATALIS_STUDENT_KEY: key,
    KATALIS_STUDENT_OFFICER_IDS: ids, KATALIS_STUDENT_OFFICER_KEY: officerKey } = env;
  if (!token || !key || !officerKey || !ids || ![token, key, officerKey].every(value => STUDENT_PROOF.test(value))) return null;
  const officers = studentOfficerIds(ids);
  if (new Set([token, key, officerKey, env.KATALIS_CATALOG_TOKEN]).size !== 4 || !officers.length) return null;
  const configuration = { token, key, officerKey, officers: new Set(officers.map(String)) };
  if (env.NODE_ENV === 'production' && env.VERCEL_ENV === 'production' && env.KATALIS_LOCAL_STUDENT !== '1' && env.KATALIS_STUDENT_LIVE === '1') {
    // Student writes need a session connection of their own: the shared Payload
    // pool may use a transaction pooler, where BEGIN and row locks are unsafe.
    const database = URL.parse(env.KATALIS_STUDENT_DATABASE_URI ?? '');
    const ca = env.KATALIS_STUDENT_DB_CA?.replaceAll('\\n', '\n');
    if (!database || !ca || database.protocol !== 'postgresql:' || database.port !== '5432' ||
        !(/\.(supabase\.com|supabase\.co)$/.test(database.hostname)) || database.search) return null;
    return { ...configuration, origin: 'https://persama.my.id', ca, databaseUri: database.href };
  }
  if (env.NODE_ENV === 'development' && !env.VERCEL_ENV && env.KATALIS_LOCAL_STUDENT === '1' && env.DATABASE_URI === fixtureDatabase) {
    return { ...configuration, origin: 'http://127.0.0.1:3117', ca: null, databaseUri: fixtureDatabase };
  }
  return null;
}

export function parseOfficerReference(value: unknown) {
  if (typeof value !== 'string') return null;
  const reference = value.trim().toLowerCase();
  if (!/^[a-f0-9]{4}(?:[ -][a-f0-9]{4}){3}$/.test(reference)) return null;
  return reference.replace(/[ -]/g, '');
}

function equalSecret(value: unknown, expected: string) {
  return typeof value === 'string' && STUDENT_PROOF.test(value) && timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}

export function authorizedStudentService(authorization: string | null, config: StudentConfig | null) {
  return Boolean(config && authorization?.startsWith('Bearer ') && equalSecret(authorization.slice(7), config.token));
}

export function officerCanActivate(user: { id: string | number; collection?: string } | null, config: StudentConfig | null) {
  return Boolean(user?.collection === 'users' && config?.officers.has(String(user.id)));
}

export function officerKeyMatches(value: unknown, config: StudentConfig) {
  return equalSecret(value, config.officerKey);
}

export function activationReference(proof: unknown, now = Math.floor(Date.now() / 1000)) {
  if (typeof proof !== 'string' || !STUDENT_PROOF.test(proof)) return null;
  const created = Number.parseInt(proof.slice(0, 8), 16);
  if (created > now + 30 || created <= now - 600) return null;
  return createHash('sha256').update(`katalis-activation:${proof}`).digest('hex').slice(0, 16);
}

export function studentDigest(key: string, purpose: string, value: string) {
  return createHmac('sha256', Buffer.from(key, 'hex')).update(`${purpose}:${value}`).digest('hex');
}
