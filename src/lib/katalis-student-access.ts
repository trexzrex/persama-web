import { createHmac, timingSafeEqual } from 'node:crypto';

import { applicationEnabled, APPLICATION_DATABASE, APPLICATION_ORIGIN } from './katalis-local';

const fixtureDatabase = 'postgresql://katalis_fixture@127.0.0.1:55431/katalis_student_test?sslmode=disable';
export const STUDENT_PROOF = /^[a-f0-9]{64}$/;
export const STUDENT_NIS = /^[0-9]{1,20}$/;

export type StudentConfig = NonNullable<ReturnType<typeof studentConfig>>;

export function studentConfig(env = process.env) {
  const { KATALIS_STUDENT_TOKEN: token, KATALIS_STUDENT_KEY: key } = env;
  if (!token || !key || ![token, key].every(value => STUDENT_PROOF.test(value))) return null;
  if (new Set([token, key, env.KATALIS_CATALOG_TOKEN]).size !== 3) return null;
  const configuration = { token, key };
  if (env.KATALIS_LOCAL_APPLICATION === '1' || env.DATABASE_URI === APPLICATION_DATABASE) {
    return applicationEnabled(env) ? { ...configuration, origin: APPLICATION_ORIGIN, ca: null, databaseUri: APPLICATION_DATABASE } : null;
  }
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

function equalSecret(value: unknown, expected: string) {
  return typeof value === 'string' && STUDENT_PROOF.test(value) && timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}

export function authorizedStudentService(authorization: string | null, config: StudentConfig | null) {
  return Boolean(config && authorization?.startsWith('Bearer ') && equalSecret(authorization.slice(7), config.token));
}

export function studentDigest(key: string, purpose: string, value: string) {
  return createHmac('sha256', Buffer.from(key, 'hex')).update(`${purpose}:${value}`).digest('hex');
}
